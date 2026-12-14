// Run:  npm run build   then   node --env-file=.env tests/smoke/line.mjs [folder for screenshots]
// LINE notifications end to end, against a stand-in for LINE's API: linking by one-time code, the
// webhook's signature check, the three approval messages, blocking, a LINE outage, and the admin view.
// Starts its own production server on :3100 with its own throwaway database on the same PostgreSQL
// server as DATABASE_URL (dropped at the end), so the development data is never read or changed.
import crypto from "node:crypto";
import http from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const PROJECT = fileURLToPath(new URL("../..", import.meta.url)).replace(/[\\/]$/, "");
const req = createRequire(`${PROJECT}/package.json`);
const pg = req("pg");
const puppeteer = await import(new URL("../../node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js", import.meta.url)).then((m) => m.default);
const BASE = "http://localhost:3100";
const SECRET = "smoke-channel-secret";
const CRON = "smoke-cron-secret-0123456789-0123456789";
const SHOTS = process.argv[2];
const AUTH_SECRET = "smoke-auth-secret-0123456789-0123456789";
const DB_NAME = `quotation_line_smoke_${crypto.randomBytes(4).toString("hex")}`;
const dbUrl = new URL(process.env.DATABASE_URL);
dbUrl.pathname = `/${DB_NAME}`;
const results = [];
const check = (name, ok, extra = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(200); } }

// ── stand-in for api.line.me ──
const line = { pushes: [], replies: [], keys: new Set(), mode: "ok" };
const fake = http.createServer((q, r) => {
  let body = "";
  q.on("data", (c) => (body += c));
  q.on("end", () => {
    const send = (status, json) => { r.writeHead(status, { "content-type": "application/json" }); r.end(JSON.stringify(json)); };
    if (q.headers.authorization !== "Bearer smoke-token") return send(401, { message: "Authentication failed" });
    if (q.url === "/v2/bot/info") return send(200, { userId: "Ubot", basicId: "@000smoke", displayName: "JCP ทดสอบ" });
    if (q.url === "/v2/bot/message/quota") return send(200, { type: "limited", value: 300 });
    if (q.url === "/v2/bot/message/quota/consumption") return send(200, { totalUsage: line.pushes.length });
    const json = JSON.parse(body || "{}");
    if (q.url === "/v2/bot/message/reply") { line.replies.push(json); return send(200, {}); }
    if (q.url === "/v2/bot/message/push") {
      const key = q.headers["x-line-retry-key"];
      if (line.mode === "quota") { line.pushes.push({ refused: true }); return send(429, { message: "You have reached your monthly limit." }); }
      if (line.keys.has(key)) return send(409, { message: "The retry key is already accepted" });
      line.keys.add(key);
      line.pushes.push(json);
      // "flaky": LINE accepted the message but the answer was an error; trying again must not send twice
      return line.mode === "flaky" ? send(500, { message: "Internal error" }) : send(200, {});
    }
    send(404, {});
  });
});
await new Promise((r) => fake.listen(4010, "127.0.0.1", r));

// ── throwaway database: one executive, one salesperson, one admin, one quotation below the minimum price ──
const adminDb = new pg.Client({ connectionString: process.env.DATABASE_URL });
await adminDb.connect();
await adminDb.query(`create database ${DB_NAME}`);
// setting up can fail too: never leave the database behind
process.on("uncaughtException", async (e) => { console.error(e); await adminDb.query(`drop database if exists ${DB_NAME} with (force)`).catch(() => {}); process.exit(1); });
execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { cwd: PROJECT, env: { ...process.env, DATABASE_URL: dbUrl.href }, stdio: "pipe" });
const db = new pg.Client({ connectionString: dbUrl.href });
await db.connect();
const insert = (table, row) => db.query(`insert into ${table} (${Object.keys(row).map((k) => `"${k}"`).join(",")}) values (${Object.keys(row).map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row));
const now = new Date();
await insert("company", { id: "c1", code: "SMK", nameTh: "บริษัท ทดสอบ จำกัด", taxId: "0000000000000", addressTh: "กรุงเทพฯ", updatedAt: now });
const people = {
  exec: { id: "u-exec", name: "ผู้บริหาร ทดสอบ", role: "executive", token: crypto.randomUUID() },
  sales: { id: "u-sales", name: "พนักงานขาย ทดสอบ", role: "sales", token: crypto.randomUUID() },
  admin: { id: "u-admin", name: "ผู้ดูแล ทดสอบ", role: "admin", token: crypto.randomUUID() },
  other: { id: "u-other", name: "ผู้บริหาร ไม่เชื่อมต่อ", role: "executive", token: crypto.randomUUID() },
};
for (const p of Object.values(people)) {
  await insert('"user"', { id: p.id, name: p.name, email: `${p.id}@example.com`, role: p.role, companyId: "c1", mustChangePassword: false, twoFactorEnabled: p.role !== "sales", updatedAt: now });
  await insert("session", { id: `s-${p.id}`, token: p.token, userId: p.id, expiresAt: new Date(Date.now() + 3_600_000), updatedAt: now });
}
const { exec, sales } = people;
const tempId = "q-smoke";
const number = "QT-SMK-9912-0001";
await insert("customer", { id: "cu1", type: "JURISTIC", name: "ลูกค้า ทดสอบ", taxId: "1111111111111", address: "กรุงเทพฯ", ownerId: sales.id, updatedAt: now });
await insert("quotation", {
  id: tempId, number, companyId: "c1", customerId: "cu1", ownerId: sales.id, createdById: sales.id, issueDate: now, validityDays: 30, validUntil: new Date(Date.now() + 30 * 86_400_000), creditDays: 30,
  customerName: "ลูกค้า ทดสอบ", customerBranchCode: "00000", customerAddress: "กรุงเทพฯ", subtotalSatang: 750000, billDiscountSatang: 0, afterDiscountSatang: 750000, vatRateBp: 700, vatSatang: 52500, totalSatang: 802500,
  requiresApproval: true, updatedAt: now,
});
await insert("quotation_item", { id: "i1", quotationId: tempId, position: 1, productCode: "P1", name: "สินค้า ทดสอบ", unit: "ชิ้น", quantityMilli: 100000, unitPriceSatang: 7500, listPriceSatang: 10000, minPriceSatang: 8123, discountSatang: 0, netSatang: 750000, billShareSatang: 0, approvalReason: "belowMin" });

// ── our server, production build ──
const web = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "3100"], {
  cwd: PROJECT,
  env: {
    ...process.env, NODE_ENV: "production", ALLOW_INCOMPLETE_ENV: "1", DATABASE_URL: dbUrl.href, BETTER_AUTH_SECRET: AUTH_SECRET, APP_URL: BASE, BETTER_AUTH_URL: BASE, CRON_SECRET: CRON, RESEND_API_KEY: "", STORAGE_DIR: `${PROJECT}/storage`,
    LINE_CHANNEL_SECRET: SECRET, LINE_CHANNEL_ACCESS_TOKEN: "smoke-token", LINE_API_BASE: "http://127.0.0.1:4010",
  },
});
let log = "";
web.stdout.on("data", (d) => (log += d));
web.stderr.on("data", (d) => (log += d));

const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const LINE_EXEC = "Usmokeexec0001";
const LINE_SALES = "Usmokesales0001";
let browser;

// signed in by a session made above: the password and two-step pages are not what is tested here
async function signedInPage(p) {
  const ctx = await browser.createBrowserContext();
  const sig = crypto.createHmac("sha256", AUTH_SECRET).update(p.token).digest("base64");
  await ctx.setCookie({ name: "better-auth.session_token", value: encodeURIComponent(`${p.token}.${sig}`), domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  await page.setViewport({ width: 1280, height: 1000 });
  return page;
}
const text = (page) => page.evaluate(() => document.body.innerText);
async function click(page, label, scope = "body") {
  const ok = await until(() => page.evaluate((l, s) => {
    const b = [...document.querySelectorAll(`${s} button, ${s} a`)].find((x) => x.innerText.trim() === l && !x.disabled && x.offsetParent !== null);
    if (b) b.click();
    return !!b;
  }, label, scope));
  if (!ok) throw new Error(`no button "${label}"`);
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const webhook = (events, { secret = SECRET, body = JSON.stringify({ destination: "Ubot", events }) } = {}) =>
  fetch(`${BASE}/api/line/webhook`, { method: "POST", headers: { "x-line-signature": crypto.createHmac("sha256", secret).update(body).digest("base64") }, body }).then((r) => r.status);
const say = (userId, t) => webhook([{ type: "message", replyToken: crypto.randomUUID(), source: { type: "user", userId }, message: { type: "text", text: t } }]);
const linkOf = (id) => one(`select "lineUserId", "blockedAt" from line_link where "userId" = $1`, [id]);

try {
  if (!(await until(() => fetch(`${BASE}/api/health`).then((r) => r.ok, () => false), 30000))) throw new Error(`server did not start\n${log}`);
  // ── webhook protection ──
  check("webhook: wrong signature refused", (await webhook([], { secret: "wrong" })) === 401);
  check("webhook: no signature refused", (await fetch(`${BASE}/api/line/webhook`, { method: "POST", body: "{}" })).status === 401);
  const big = new ReadableStream({ start() { this.n = 0; }, pull(c) { if (this.n++ < 40) c.enqueue(new Uint8Array(100_000)); else c.close(); } });
  const bigStatus = await fetch(`${BASE}/api/line/webhook`, { method: "POST", headers: { "x-line-signature": "AAAA" }, body: big, duplex: "half" }).then((x) => x.status, (e) => e.cause?.code ?? e.message);
  check("webhook: an oversized body without Content-Length is cut off", bigStatus === 413 || bigStatus === "ECONNRESET" || bigStatus === "UND_ERR_SOCKET", String(bigStatus));
  check("webhook: LINE's Verify call (no events) answers 200", (await webhook([])) === 200);
  check("webhook: malformed events do not break it", (await webhook([null, 5, {}, { type: "message", source: { type: "user" } }])) === 200);

  // ── linking ──
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  const linkUser = async (person, shotName) => {
    const page = await signedInPage(person);
    await page.goto(`${BASE}/profile`, { waitUntil: "networkidle2" });
    await click(page, "เชื่อมต่อ LINE");
    const code = await until(async () => /JCP-[2-9A-Z]{4}-[2-9A-Z]{4}/.exec(await text(page))?.[0]);
    await shot(page, `${shotName}-code`);
    return { page, code };
  };
  const ex = await linkUser(exec, "profile-exec");
  check("executive gets a code", !!ex.code);
  const stored = (await one(`select "codeHash" h from line_link_code where "userId" = $1`, [exec.id])).h;
  check("the code is stored only as a hash", stored === crypto.createHash("sha256").update(`line-link:${ex.code.replace(/JCP|-/g, "")}`).digest("hex"));
  await say(LINE_EXEC, "สวัสดีครับ");
  check("ordinary chat is not answered", line.replies.length === 0);
  await say(LINE_EXEC, "JCP-2222-2222");
  check("a wrong code is refused", line.replies.at(-1)?.messages[0].text.includes("รหัสไม่ถูกต้อง") && !(await linkOf(exec.id)));
  await say(LINE_EXEC, `รหัส ${ex.code.toLowerCase()} ครับ`);
  check("the right code links the account", (await linkOf(exec.id))?.lineUserId === LINE_EXEC && line.replies.at(-1).messages[0].text.includes(exec.name));
  check("the profile page shows it without reloading", !!(await until(async () => (await text(ex.page)).includes("เชื่อมต่อเมื่อ"))));
  await shot(ex.page, "profile-exec-linked");
  await say(LINE_EXEC, ex.code);
  check("the same code again only says it is linked", line.replies.at(-1).messages[0].text.includes("อยู่แล้ว"));

  const sa = await linkUser(sales, "profile-sales");
  await say(LINE_EXEC, sa.code);
  check("a LINE account of someone else is refused", line.replies.at(-1).messages[0].text.includes(exec.name) && !(await linkOf(sales.id)));
  await say(LINE_SALES, sa.code);
  check("…and the code still works from the right one", (await linkOf(sales.id))?.lineUserId === LINE_SALES);
  await db.query(`insert into line_link_code ("userId", "codeHash", "expiresAt") values ($1, $2, now() - interval '1 minute')`, [sales.id, crypto.createHash("sha256").update("line-link:EXPRD234").digest("hex")]);
  await say("Usmokeother", "JCP-EXPR-D234");
  check("an expired code is refused", line.replies.at(-1).messages[0].text.includes("หมดอายุ") && (await linkOf(sales.id)).lineUserId === LINE_SALES);

  // ── approval messages ──
  async function askApproval(reason) {
    await sa.page.goto(`${BASE}/quotations/${tempId}`, { waitUntil: "networkidle2" });
    await click(sa.page, "ขออนุมัติ");
    await sa.page.waitForSelector("[role=dialog] textarea");
    await sa.page.type("[role=dialog] textarea", reason);
    await click(sa.page, "ส่งขออนุมัติ", "[role=dialog]");
    return until(() => one(`select id from approval_request where "quotationId" = $1 and status = 'PENDING'`, [tempId]));
  }
  async function decide(requestId, mode, button, note) {
    await ex.page.goto(`${BASE}/approvals/${requestId}`, { waitUntil: "networkidle2" });
    await click(ex.page, mode);
    if (note) await ex.page.type("#decision-note", note);
    await click(ex.page, button);
    return until(() => one(`select 1 from approval_request where id = $1 and status <> 'PENDING'`, [requestId]));
  }
  line.pushes.length = 0;
  const r1 = await askApproval("คู่แข่งเสนอราคาต่ำกว่า");
  await until(() => line.pushes.length >= 1);
  const p1 = line.pushes[0];
  const s1 = JSON.stringify(p1 ?? {});
  check("new request: the executive gets a LINE message", p1?.to === LINE_EXEC && s1.includes(number) && s1.includes("คู่แข่งเสนอราคาต่ำกว่า") && s1.includes(`/approvals/${r1.id}`));
  check("…without the minimum price", !s1.includes("81.23"));
  check("…and only the executive", line.pushes.length === 1);

  await db.query(`update approval_request set "createdAt" = now() - interval '3 days' where id = $1`, [r1.id]);
  line.mode = "flaky";
  const cron = await fetch(`${BASE}/api/cron/approval-reminders`, { method: "POST", headers: { authorization: `Bearer ${CRON}` } });
  const reminders = line.pushes.slice(1).filter((p) => JSON.stringify(p).includes(number));
  check("reminder: sent once even when LINE answers with an error after accepting it", cron.status === 200 && reminders.length === 1 && reminders[0].to === LINE_EXEC, `${reminders.length}`);
  line.mode = "ok";

  line.pushes.length = 0;
  await decide(r1.id, "ไม่อนุมัติ", "ยืนยันไม่อนุมัติ", "ราคาต่ำเกินไป");
  await until(() => line.pushes.length >= 1);
  check("decision: the owner gets the result with the note", line.pushes.length === 1 && line.pushes[0].to === LINE_SALES && JSON.stringify(line.pushes[0]).includes("ราคาต่ำเกินไป") && JSON.stringify(line.pushes[0]).includes(`/quotations/${tempId}`));

  // ── blocked, and LINE refusing ──
  await webhook([{ type: "unfollow", source: { type: "user", userId: LINE_SALES } }]);
  check("blocking the account is noticed", !!(await linkOf(sales.id)).blockedAt);
  await db.query(`update quotation set status = 'DRAFT', "requiresApproval" = true where id = $1`, [tempId]);
  line.mode = "quota";
  line.pushes.length = 0;
  const r2 = await askApproval("ทดสอบโควตาหมด");
  check("quota used up: the request is still made, with its bell", !!r2 && !!(await one(`select 1 from notification where data->>'approvalId' = $1 and "userId" = $2`, [r2.id, exec.id])));
  await until(() => log.includes("monthly limit"));
  check("…and the log says why, without IDs or the token", log.includes("You have reached your monthly limit.") && !log.includes(LINE_EXEC) && !log.includes("smoke-token") && line.pushes.length === 1);
  line.mode = "ok";
  line.pushes.length = 0;
  await decide(r2.id, "อนุมัติ", "ยืนยันอนุมัติ");
  await sleep(1500);
  check("a blocked user is not messaged", line.pushes.length === 0);
  await webhook([{ type: "follow", source: { type: "user", userId: LINE_SALES } }]);
  check("unblocking resumes", (await linkOf(sales.id)).blockedAt === null);
  await db.query(`update line_link set "blockedAt" = now() where "userId" = $1`, [sales.id]);
  await say(LINE_SALES, "สวัสดี");
  check("…also when only a later message arrives", (await linkOf(sales.id)).blockedAt === null);

  // ── admin, and disconnecting ──
  const ad = await signedInPage(people.admin);
  await ad.goto(`${BASE}/admin/settings`, { waitUntil: "networkidle2" });
  const adminText = await text(ad);
  check("admin sees the account, the quota, the webhook address and who is linked", ["@000smoke", "300", "/api/line/webhook", exec.name, "เชื่อมต่อแล้ว", "ยังไม่เชื่อมต่อ"].every((x) => adminText.includes(x)));
  await shot(ad, "admin-settings");
  await ad.evaluate((n) => [...document.querySelectorAll("li")].find((x) => x.innerText.includes(n)).querySelector("button").click(), exec.name);
  await click(ad, "ยกเลิกการเชื่อมต่อ", "[role=dialog]");
  const audited = () => one(`select 1 from audit_log where action = 'user.line_unlink' and "entityId" = $1 and "actorId" = $2`, [exec.id, people.admin.id]);
  check("admin disconnects someone's LINE, and it is in the history", !!(await until(async () => !(await linkOf(exec.id)) && (await audited()))));
  await db.query(`insert into line_link ("userId", "lineUserId") values ($1, $2)`, [people.other.id, "Usmokeother0001"]);
  await ad.goto(`${BASE}/admin/users/${people.other.id}`, { waitUntil: "networkidle2" });
  await click(ad, "ปิดใช้งานบัญชี");
  await click(ad, "ปิดใช้งานบัญชี", "[role=dialog]").catch(() => click(ad, "ยืนยัน", "[role=dialog]"));
  check("deactivating an account frees its LINE", !!(await until(async () => !(await linkOf(people.other.id)))));
  await ad.goto(`${BASE}/profile`, { waitUntil: "networkidle2" });
  check("admin without a sales or executive role has no LINE card", !(await text(ad)).includes("แจ้งเตือนทาง LINE"));

  await sa.page.goto(`${BASE}/profile`, { waitUntil: "networkidle2" });
  await click(sa.page, "ยกเลิกการเชื่อมต่อ");
  await click(sa.page, "ยกเลิกการเชื่อมต่อ", "[role=dialog]");
  check("disconnecting removes the link", !!(await until(async () => !(await linkOf(sales.id)))));
  await sa.page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await sa.page.goto(`${BASE}/profile`, { waitUntil: "networkidle2" });
  await click(sa.page, "เชื่อมต่อ LINE");
  const phone = await until(() => sa.page.evaluate(() => { const a = [...document.querySelectorAll("a[href*='line.me/R/oaMessage/%40000smoke/?JCP-']")]; return a.some((x) => x.offsetParent) && { wide: document.documentElement.scrollWidth > innerWidth }; }));
  check("on a phone: a button opens the chat, nothing overflows", !!phone && !phone.wide);
  await shot(sa.page, "profile-sales-phone");
} catch (e) {
  check("test ran to the end", false, e.stack);
  console.log(log.slice(-2000));
} finally {
  await browser?.close();
  web.kill();
  fake.close();
  await db.end();
  await adminDb.query(`drop database ${DB_NAME} with (force)`);
  await adminDb.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
