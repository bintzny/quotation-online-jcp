import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { addFriendUrl, approvalLineMessage, extractLinkCode, formatLinkCode, hashLinkCode, newLinkCode, oaMessageUrl, verifyLineSignature } from "@/server/domain/line";
import { checkProductionEnv } from "@/server/domain/env-check";

describe("webhook signature", () => {
  const secret = "channel-secret";
  const body = JSON.stringify({ destination: "U1", events: [] });
  const good = createHmac("sha256", secret).update(body).digest("base64");
  it("accepts only the exact body signed with our secret", () => {
    expect(verifyLineSignature(body, good, secret)).toBe(true);
    expect(verifyLineSignature(`${body} `, good, secret)).toBe(false);
    expect(verifyLineSignature(body, good, "other")).toBe(false);
    expect(verifyLineSignature(body, null, secret)).toBe(false);
    expect(verifyLineSignature(body, "short", secret)).toBe(false);
    expect(verifyLineSignature(body, createHmac("sha256", "").update(body).digest("base64"), "")).toBe(false);
  });
});

describe("link code", () => {
  it("is random, unambiguous and found again in what the user sends", () => {
    const codes = new Set(Array.from({ length: 200 }, newLinkCode));
    expect(codes.size).toBe(200);
    for (const c of codes) {
      expect(c).toMatch(/^[2-9A-HJ-NP-Z]{8}$/);
      expect(extractLinkCode(formatLinkCode(c))).toBe(c);
    }
  });
  it("tolerates how people type it", () => {
    expect(extractLinkCode("JCP-ABCD-2345")).toBe("ABCD2345");
    expect(extractLinkCode("  jcp abcd 2345 ")).toBe("ABCD2345");
    expect(extractLinkCode("เชื่อมต่อ JCP-ABCD-2345 ครับ")).toBe("ABCD2345");
    expect(extractLinkCode("JCPABCD2345")).toBe("ABCD2345");
    expect(extractLinkCode("JCP–ABCD–2345")).toBe("ABCD2345"); // phone keyboards turn - into –
  });
  it("ignores ordinary chat", () => {
    expect(extractLinkCode("สวัสดีครับ")).toBeNull();
    expect(extractLinkCode("ABCD2345")).toBeNull();
    expect(extractLinkCode("QT-JCP-2612-0001")).toBeNull();
    expect(extractLinkCode("JCP-ABCD-23456")).toBeNull();
    expect(extractLinkCode("JCP-ABCD-234")).toBeNull();
  });
  it("is stored as a hash", () => {
    expect(hashLinkCode("ABCD2345")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashLinkCode("ABCD2345")).not.toBe(hashLinkCode("ABCD2346"));
  });
});

describe("LINE links", () => {
  it("percent-encodes the account ID and the text", () => {
    expect(addFriendUrl("@216ruabc")).toBe("https://line.me/R/ti/p/%40216ruabc");
    expect(oaMessageUrl("@216ruabc", "JCP-ABCD-2345")).toBe("https://line.me/R/oaMessage/%40216ruabc/?JCP-ABCD-2345");
  });
});

describe("approval message", () => {
  const d = { number: "QT-BKK-2612-0001", customer: "ACME", totalSatang: 1234550, requester: "Somchai", reason: "คู่แข่งเสนอต่ำกว่า", link: "https://q.example.com/approvals/a1" };
  const texts = (m: unknown): string[] => {
    const out: string[] = [];
    const walk = (x: unknown) => {
      if (Array.isArray(x)) x.forEach(walk);
      else if (x && typeof x === "object") {
        const o = x as Record<string, unknown>;
        if (o.type === "text") out.push(String(o.text));
        Object.values(o).forEach(walk);
      }
    };
    walk(m);
    return out;
  };
  it("shows what the executive needs and opens outside the LINE browser", () => {
    const m = approvalLineMessage("requested", d);
    expect(m.type).toBe("flex");
    const all = texts(m).join("\n");
    for (const s of ["QT-BKK-2612-0001", "ACME", "12,345.50", "Somchai", "คู่แข่งเสนอต่ำกว่า"]) expect(all).toContain(s);
    expect(m.altText).toContain("QT-BKK-2612-0001");
    expect(JSON.stringify(m)).toContain("https://q.example.com/approvals/a1?openExternalBrowser=1");
  });
  it("has one button, and it only opens the system", () => {
    const uris = JSON.stringify(approvalLineMessage("requested", d)).match(/"action":\{[^}]*\}/g)!;
    expect(uris).toHaveLength(1);
    expect(uris[0]).toContain('"type":"uri"');
  });
  it("stays valid with empty or very long values", () => {
    const m = approvalLineMessage("rejected", { ...d, customer: " ", requester: "", reason: null, note: "ก".repeat(5000), link: d.link });
    expect(texts(m).every((s) => s.trim().length > 0 && s.length <= 400)).toBe(true);
    expect(approvalLineMessage("approved", { ...d, customer: "x".repeat(3000) }).altText.length).toBeLessThanOrEqual(400);
  });
});

describe("LINE settings", () => {
  const good = {
    DATABASE_URL: "x", BETTER_AUTH_SECRET: "x".repeat(44), APP_URL: "https://q.example.com", BETTER_AUTH_URL: "https://q.example.com",
    STORAGE_DIR: "/var/data/storage", RESEND_API_KEY: "re_x", MAIL_FROM: "a@example.com", CRON_SECRET: "y".repeat(44), CLIENT_IP_HEADER: "x-real-ip",
  };
  it("is optional, and half a configuration only warns", () => {
    expect(checkProductionEnv(good)).toEqual({ errors: [], warnings: [] });
    expect(checkProductionEnv({ ...good, LINE_CHANNEL_SECRET: "s", LINE_CHANNEL_ACCESS_TOKEN: "t" })).toEqual({ errors: [], warnings: [] });
    const half = checkProductionEnv({ ...good, LINE_CHANNEL_SECRET: "s" });
    expect(half.errors).toEqual([]);
    expect(half.warnings[0]).toMatch(/LINE_CHANNEL_ACCESS_TOKEN/);
    expect(checkProductionEnv({ ...good, LINE_API_BASE: "http://localhost:4010" }).warnings[0]).toMatch(/LINE_API_BASE/);
  });
});
