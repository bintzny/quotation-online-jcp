import "server-only";
import { randomUUID } from "node:crypto";
import type { LineMessage } from "@/server/domain/line";

// LINE Messaging API client (the company's internal Official Account). Switched off unless both
// LINE_CHANNEL_SECRET and LINE_CHANNEL_ACCESS_TOKEN are set: then nothing about LINE is shown.
// Log lines carry the HTTP status and LINE's own error text only, never tokens, user IDs or content.

/** Read at request time, never baked in at build. */
export function lineEnabled(): boolean {
  return !!process.env.LINE_CHANNEL_SECRET && !!process.env.LINE_CHANNEL_ACCESS_TOKEN;
}

const base = () => (process.env.LINE_API_BASE || "https://api.line.me").replace(/\/$/, ""); // override: tests/smoke/line.mjs

class LineError extends Error {
  constructor(public status: number, message: string) {
    super(`LINE ${status}: ${message}`);
  }
}

async function call(path: string, init: { body?: unknown; retryKey?: string; timeoutMs?: number } = {}): Promise<unknown> {
  const res = await fetch(`${base()}${path}`, {
    method: init.body === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${process.env.LINE_CHANNEL_ACCESS_TOKEN}`,
      ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(init.retryKey ? { "X-Line-Retry-Key": init.retryKey } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
    signal: AbortSignal.timeout(init.timeoutMs ?? 10_000),
  });
  const json = (await res.json().catch(() => null)) as { message?: string } | null;
  if (!res.ok) throw new LineError(res.status, String(json?.message ?? "unknown").slice(0, 200));
  return json;
}

/** Send one message to one person. Counts toward the monthly quota. Throws when LINE refuses it. */
export async function pushMessage(to: string, message: LineMessage): Promise<void> {
  const retryKey = randomUUID(); // LINE delivers a key only once, so trying again cannot send twice
  const send = () => call("/v2/bot/message/push", { body: { to, messages: [message] }, retryKey });
  try {
    await send();
  } catch (e) {
    if (e instanceof LineError && e.status < 500) throw e; // wrong token, quota used up, …: trying again will not help
    try {
      await send();
    } catch (again) {
      if (again instanceof LineError && again.status === 409) return; // the first attempt did arrive
      throw again;
    }
  }
}

/** Answer a message the user just sent. Free of charge; the token works once, within a minute. */
export async function replyText(replyToken: string, text: string): Promise<void> {
  await call("/v2/bot/message/reply", { body: { replyToken, messages: [{ type: "text", text }] } });
}

export type BotInfo = { basicId: string; displayName: string };
let botCache: { token: string; at: number; info: BotInfo } | null = null;

/** The Official Account's ID and name (kept for an hour). */
export async function botInfo(): Promise<BotInfo> {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN ?? "";
  if (botCache && botCache.token === token && Date.now() - botCache.at < 3_600_000) return botCache.info;
  const r = (await call("/v2/bot/info", { timeoutMs: 5_000 })) as { basicId?: string; displayName?: string } | null;
  if (!r?.basicId) throw new Error("LINE bot info without basicId");
  const info = { basicId: r.basicId, displayName: r.displayName ?? r.basicId };
  botCache = { token, at: Date.now(), info };
  return info;
}

/** Messages sent this month and the plan's limit (null: no limit). */
export async function quotaUsage(): Promise<{ used: number; limit: number | null }> {
  const [q, c] = (await Promise.all([
    call("/v2/bot/message/quota", { timeoutMs: 5_000 }),
    call("/v2/bot/message/quota/consumption", { timeoutMs: 5_000 }),
  ])) as [{ type?: string; value?: number } | null, { totalUsage?: number } | null];
  return { used: c?.totalUsage ?? 0, limit: q?.type === "limited" ? (q.value ?? 0) : null };
}
