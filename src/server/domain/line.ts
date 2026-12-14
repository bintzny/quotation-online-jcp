// LINE notification rules (pure): webhook signature, one-time link codes, and message content.
// The messages never contain minimum prices and have no approve button: approval happens in the
// system only (requirements, section 6).
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { formatSatang } from "./money";

/** LINE signs the raw request body: base64(HMAC-SHA256(channel secret, body)). */
export function verifyLineSignature(rawBody: string, header: string | null, channelSecret: string): boolean {
  if (!header || !channelSecret) return false;
  const expected = createHmac("sha256", channelSecret).update(rawBody).digest();
  const given = Buffer.from(header, "base64");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// ── One-time link code ──

export const LINK_CODE_MINUTES = 10;

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // 32 symbols, without 0/O and 1/I
const CODE_IN_TEXT = /(?<![A-Z0-9-])JCP[\s-]*([2-9A-HJ-NP-Z]{4})[\s-]*([2-9A-HJ-NP-Z]{4})(?![A-Z0-9])/;

/** 8 symbols = 40 random bits; valid for 10 minutes and once, so guessing is not practical. */
export function newLinkCode(): string {
  return [...randomBytes(8)].map((b) => ALPHABET[b & 31]).join("");
}

/** What the user sends in the chat, e.g. "JCP-ABCD-2345". */
export function formatLinkCode(code: string): string {
  return `JCP-${code.slice(0, 4)}-${code.slice(4)}`;
}

/** The code inside a chat message, or null for ordinary chat (and for document numbers). */
export function extractLinkCode(text: string): string | null {
  const m = CODE_IN_TEXT.exec(text.toUpperCase().replace(/[‐-―−]/g, "-"));
  return m ? m[1] + m[2] : null;
}

export function hashLinkCode(code: string): string {
  return createHash("sha256").update(`line-link:${code}`).digest("hex");
}

// ── LINE app links (they open in LINE on a phone, not in LINE for PC) ──

export function addFriendUrl(basicId: string): string {
  return `https://line.me/R/ti/p/${encodeURIComponent(basicId)}`;
}
/** Opens the chat with the text typed in; the user only presses send. */
export function oaMessageUrl(basicId: string, text: string): string {
  return `https://line.me/R/oaMessage/${encodeURIComponent(basicId)}/?${encodeURIComponent(text)}`;
}

// ── Approval messages ──

export type LineApprovalKind = "requested" | "reminder" | "approved" | "rejected" | "countered";
export type LineApprovalData = {
  number: string;
  customer: string;
  totalSatang: number;
  requester?: string;
  reason?: string | null;
  note?: string | null;
  link: string;
};
export type LineMessage = { type: "flex"; altText: string; contents: object } | { type: "text"; text: string };

const TITLE: Record<LineApprovalKind, string> = {
  requested: "มีคำขออนุมัติราคา",
  reminder: "เตือน: คำขออนุมัติราคายังรอการพิจารณา",
  approved: "อนุมัติราคาแล้ว",
  rejected: "ไม่อนุมัติราคา",
  countered: "ผู้บริหารเสนอราคาใหม่และอนุมัติแล้ว",
};
const HINT: Record<LineApprovalKind, string> = {
  requested: "กรุณาเปิดในระบบเพื่อพิจารณา",
  reminder: "รอเกิน 4 ชั่วโมงทำการแล้ว กรุณาเปิดในระบบเพื่อพิจารณา",
  approved: "ส่งใบเสนอราคาให้ลูกค้าได้",
  rejected: "ดูรายละเอียดและแก้ไขใบเสนอราคาได้ในระบบ",
  countered: "ระบบปรับราคาในใบเสนอราคาแล้ว กรุณาตรวจสอบก่อนส่งลูกค้า",
};
const COLOR: Record<LineApprovalKind, string> = {
  requested: "#0f3d2b", reminder: "#8a6a24", approved: "#0f3d2b", rejected: "#b3261e", countered: "#8a6a24",
};

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** LINE's built-in browser has no sign-in session; this opens the phone's normal browser instead. */
function externalLink(link: string): string {
  const u = new URL(link);
  u.searchParams.set("openExternalBrowser", "1");
  return u.toString();
}

export function approvalLineMessage(kind: LineApprovalKind, d: LineApprovalData): Extract<LineMessage, { type: "flex" }> {
  const rows: [string, string][] = [
    ["เลขที่", d.number],
    ["ลูกค้า", d.customer],
    ["ยอดรวม", `${formatSatang(d.totalSatang)} บาท`],
    ["ผู้ขอ", d.requester ?? ""],
    ["เหตุผล", d.reason ?? ""],
    ["หมายเหตุ", d.note ?? ""],
  ];
  // LINE refuses a message with an empty text, so a row without a value is left out
  const shown = rows.map(([k, v]) => [k, clip(v.trim(), 300)] as const).filter(([, v]) => v);
  return {
    type: "flex",
    altText: clip(`${TITLE[kind]} ${d.number} ${d.customer.trim()}`.trim(), 400),
    contents: {
      type: "bubble",
      header: {
        type: "box", layout: "vertical", backgroundColor: COLOR[kind],
        contents: [{ type: "text", text: TITLE[kind], color: "#ffffff", weight: "bold", wrap: true }],
      },
      body: {
        type: "box", layout: "vertical", spacing: "sm",
        contents: [
          ...shown.map(([label, value]) => ({
            type: "box", layout: "baseline", spacing: "sm",
            contents: [
              { type: "text", text: label, size: "sm", color: "#6b7280", flex: 3 },
              { type: "text", text: value, size: "sm", color: "#1d2622", flex: 7, wrap: true },
            ],
          })),
          { type: "text", text: HINT[kind], size: "xs", color: "#6b7280", wrap: true, margin: "lg" },
        ],
      },
      footer: {
        type: "box", layout: "vertical",
        contents: [{ type: "button", style: "primary", color: "#0f3d2b", action: { type: "uri", label: "เปิดในระบบ", uri: externalLink(d.link) } }],
      },
    },
  };
}
