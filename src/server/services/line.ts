import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import {
  approvalLineMessage, extractLinkCode, formatLinkCode, hashLinkCode, LINK_CODE_MINUTES, newLinkCode,
  type LineApprovalData, type LineApprovalKind,
} from "@/server/domain/line";
import { lineEnabled, pushMessage, replyText } from "@/server/line";

// Who receives LINE notifications: linking a user to a LINE account, the webhook that completes
// the link, and sending approval notifications to the linked users.

/** A new one-time code for this user (replaces an earlier one). Only its hash is stored. */
export async function createLinkCode(userId: string, now = new Date()): Promise<{ text: string }> {
  const code = newLinkCode();
  const data = { codeHash: hashLinkCode(code), expiresAt: new Date(now.getTime() + LINK_CODE_MINUTES * 60_000) };
  await prisma.lineLinkCode.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  return { text: formatLinkCode(code) };
}

type ClaimResult = { result: "linked"; name: string } | { result: "invalid" | "taken" };

/** The LINE account `lineUserId` sent `code`: link it to the user the code belongs to. */
export async function claimLinkCode(lineUserId: string, code: string, now = new Date()): Promise<ClaimResult> {
  const codeHash = hashLinkCode(code);
  try {
    return await prisma.$transaction(async (tx): Promise<ClaimResult> => {
      const row = await tx.lineLinkCode.findUnique({
        where: { codeHash },
        select: { userId: true, expiresAt: true, user: { select: { name: true, banned: true } } },
      });
      if (!row || row.expiresAt <= now || row.user.banned) return { result: "invalid" };
      const current = await tx.lineLink.findUnique({ where: { lineUserId }, select: { userId: true } });
      if (current && current.userId !== row.userId) return { result: "taken" }; // the code stays usable from another LINE account
      const used = await tx.lineLinkCode.deleteMany({ where: { userId: row.userId, codeHash } });
      if (used.count !== 1) return { result: "invalid" };
      const link = { lineUserId, linkedAt: now, blockedAt: null };
      await tx.lineLink.upsert({ where: { userId: row.userId }, create: { userId: row.userId, ...link }, update: link });
      // written directly: the request comes from LINE, so its IP address is not the user's
      await tx.auditLog.create({ data: { actorId: row.userId, action: "user.line_link", entityType: "user", entityId: row.userId } });
      return { result: "linked", name: row.user.name };
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { result: "taken" };
    throw e;
  }
}

/** Forget a user's LINE account and any unused code. True when an account was linked. */
export async function removeLineLink(userId: string, tx: Prisma.TransactionClient): Promise<boolean> {
  await tx.lineLinkCode.deleteMany({ where: { userId } });
  return (await tx.lineLink.deleteMany({ where: { userId } })).count > 0;
}

// ── Webhook ──

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

async function onCode(lineUserId: string, code: string): Promise<string> {
  const r = await claimLinkCode(lineUserId, code);
  if (r.result === "linked") {
    return `เชื่อมต่อกับบัญชีของ ${r.name} ในระบบใบเสนอราคาแล้ว\nระบบจะแจ้งเตือนเรื่องการอนุมัติราคาทางแชตนี้\n\nหากยังไม่ได้เพิ่มบัญชีนี้เป็นเพื่อน กรุณาเพิ่มเพื่อนด้วย เพื่อให้ได้รับข้อความ`;
  }
  // also covers the same message arriving twice
  const linked = await prisma.lineLink.findUnique({ where: { lineUserId }, select: { user: { select: { name: true } } } });
  if (r.result === "taken") return `LINE นี้เชื่อมต่อกับบัญชีของ ${linked?.user.name ?? "ผู้ใช้อื่น"} อยู่แล้ว หากต้องการเปลี่ยน กรุณายกเลิกการเชื่อมต่อในหน้าข้อมูลส่วนตัวของบัญชีเดิมก่อน`;
  if (linked) return `LINE นี้เชื่อมต่อกับบัญชีของ ${linked.user.name} อยู่แล้ว`;
  return "รหัสไม่ถูกต้องหรือหมดอายุแล้ว กรุณาขอรหัสใหม่ในหน้าข้อมูลส่วนตัวของระบบใบเสนอราคา";
}

/**
 * Events from LINE (signature already checked). Only one-to-one chats count: a link code links the
 * account, blocking or unblocking the Official Account pauses or resumes sending. Other messages are
 * not answered. One bad event never stops the others. False when an event could not be handled
 * because of an error here, so that LINE delivers it again; handling an event twice is harmless.
 */
export async function handleLineEvents(payload: unknown): Promise<boolean> {
  let ok = true;
  const events = isRecord(payload) && Array.isArray(payload.events) ? payload.events : [];
  for (const ev of events) {
    try {
      if (!isRecord(ev) || !isRecord(ev.source) || ev.source.type !== "user" || typeof ev.source.userId !== "string") continue;
      const lineUserId = ev.source.userId;
      if (ev.type === "unfollow") {
        await prisma.lineLink.updateMany({ where: { lineUserId }, data: { blockedAt: new Date() } });
      } else if (ev.type === "follow" || ev.type === "message") {
        // whoever writes to the account has not blocked it: also repairs a missed "follow"
        await prisma.lineLink.updateMany({ where: { lineUserId, blockedAt: { not: null } }, data: { blockedAt: null } });
        if (ev.type !== "message" || !isRecord(ev.message) || ev.message.type !== "text" || typeof ev.message.text !== "string") continue;
        const code = extractLinkCode(ev.message.text);
        if (!code) continue;
        const answer = await onCode(lineUserId, code);
        if (typeof ev.replyToken !== "string") continue;
        await replyText(ev.replyToken, answer).catch((e) => console.error("[line] reply not sent:", e instanceof Error ? e.message : e));
      }
    } catch (e) {
      ok = false;
      console.error("[line] webhook event failed:", e instanceof Error ? e.message : e);
    }
  }
  return ok;
}

// ── Sending ──

/**
 * Tell these users about an approval in LINE: those who linked an account, have not blocked it and
 * are still active. Call after the change is committed. Never throws: the bell is the record.
 */
export async function sendApprovalLine(kind: LineApprovalKind, userIds: string[], d: LineApprovalData): Promise<void> {
  if (!lineEnabled() || userIds.length === 0) return;
  try {
    const links = await prisma.lineLink.findMany({
      where: { userId: { in: userIds }, blockedAt: null, user: { OR: [{ banned: false }, { banned: null }] } },
      select: { lineUserId: true },
    });
    if (links.length === 0) return;
    const message = approvalLineMessage(kind, d);
    const sent = await Promise.allSettled(links.map((l) => pushMessage(l.lineUserId, message)));
    for (const r of sent) {
      if (r.status === "rejected") console.error(`[line] approval message (${kind}) not sent:`, r.reason instanceof Error ? r.reason.message : r.reason);
    }
  } catch (e) {
    console.error(`[line] approval message (${kind}) failed:`, e instanceof Error ? e.message : e);
  }
}
