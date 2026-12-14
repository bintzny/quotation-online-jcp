"use server";

import { revalidatePath } from "next/cache";
import QRCode from "qrcode";
import { prisma } from "@/server/db";
import { writeAudit } from "@/server/audit";
import { requireRole, requireUser } from "@/server/session";
import { addFriendUrl, LINK_CODE_MINUTES, oaMessageUrl } from "@/server/domain/line";
import { botInfo, lineEnabled } from "@/server/line";
import { createLinkCode, removeLineLink } from "@/server/services/line";
import type { FormState } from "./form-state";

export type LineCode = { code: string; validSeconds: number; account: string; friendUrl: string; friendQr: string; sendUrl: string; sendQr: string };

/** Start linking the signed-in user's LINE: a one-time code to send in the Official Account's chat. */
export async function createLineCodeAction(): Promise<{ error: string } | { link: LineCode }> {
  const user = await requireUser();
  if (!lineEnabled() || !user.roles.some((r) => r === "sales" || r === "executive")) return { error: "common.notFound" };
  let bot;
  try {
    bot = await botInfo();
  } catch (e) {
    console.error("[line] bot info failed:", e instanceof Error ? e.message : e);
    return { error: "line.errors.unavailable" };
  }
  const { text } = await createLinkCode(user.id);
  const friendUrl = addFriendUrl(bot.basicId);
  const sendUrl = oaMessageUrl(bot.basicId, text);
  const qr = (url: string) => QRCode.toDataURL(url, { margin: 1, width: 180 });
  const [friendQr, sendQr] = await Promise.all([qr(friendUrl), qr(sendUrl)]);
  return { link: { code: text, validSeconds: LINK_CODE_MINUTES * 60, account: `${bot.displayName} (${bot.basicId})`, friendUrl, friendQr, sendUrl, sendQr } };
}

/** Stop LINE notifications for the signed-in user. */
export async function unlinkLineAction(): Promise<FormState> {
  const user = await requireUser();
  await prisma.$transaction(async (tx) => {
    if (await removeLineLink(user.id, tx)) await writeAudit({ actorId: user.id, action: "user.line_unlink", entityType: "user", entityId: user.id }, tx);
  });
  revalidatePath("/profile");
  return { ok: true, message: "line.unlinked" };
}

/** Administrator: disconnect someone else's LINE, e.g. linked to the wrong account or a lost phone. */
export async function unlinkUserLineAction(userId: string): Promise<FormState> {
  const admin = await requireRole(["admin"]);
  await prisma.$transaction(async (tx) => {
    if (await removeLineLink(String(userId), tx)) await writeAudit({ actorId: admin.id, action: "user.line_unlink", entityType: "user", entityId: String(userId) }, tx);
  });
  revalidatePath("/admin/settings");
  return { ok: true, message: "line.unlinked" };
}
