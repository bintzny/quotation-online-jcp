// Run:  npm run build   then   node --env-file=.env tests/smoke/customers-disable.mjs [folder for screenshots]
// Switching customers off and on, and deleting unused ones: what each role sees and may do.
// Starts its own production server on :3100 with its own throwaway database on the same PostgreSQL
// server as DATABASE_URL (dropped at the end), so the development data is never read or changed.
import crypto from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const PROJECT = fileURLToPath(new URL("../..", import.meta.url)).replace(/[\\/]$/, "");
const req = createRequire(`${PROJECT}/package.json`);
const pg = req("pg");
const puppeteer = await import(new URL("../../node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js", import.meta.url)).then((m) => m.default);
const BASE = "http://localhost:3100";
const CRON = "smoke-cron-secret-0123456789-0123456789";
const SHOTS = process.argv[2];
const AUTH_SECRET = "smoke-auth-secret-0123456789-0123456789";
const DB_NAME = `quotation_customer_smoke_${crypto.randomBytes(4).toString("hex")}`;
const dbUrl = new URL(process.env.DATABASE_URL);
dbUrl.pathname = `/${DB_NAME}`;
const results = [];
const check = (name, ok, extra = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(200); } }

// ── throwaway database: users, and one customer per situation ──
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
  other: { id: "u-other", name: "พนักงานขาย คนที่สอง", role: "sales", token: crypto.randomUUID() },
};
for (const p of Object.values(people)) {
  await insert('"user"', { id: p.id, name: p.name, email: `${p.id}@example.com`, role: p.role, companyId: "c1", mustChangePassword: false, twoFactorEnabled: p.role !== "sales", updatedAt: now });
  await insert("session", { id: `s-${p.id}`, token: p.token, userId: p.id, expiresAt: new Date(Date.now() + 3_600_000), updatedAt: now });
}
const { sales, other, admin } = people;
const customer = (id, name, extra = {}) => insert("customer", { id, type: "INDIVIDUAL", name, address: "กรุงเทพฯ", ownerId: sales.id, updatedAt: now, ...extra });
const quotation = (id, customerId, status) => insert("quotation", {
  id, number: `QT-SMK-9912-${id}`, companyId: "c1", customerId, ownerId: sales.id, createdById: sales.id, status, issueDate: now, validityDays: 30, validUntil: new Date(Date.now() + 30 * 86_400_000), creditDays: 0,
  customerName: "ทดสอบ", customerBranchCode: "00000", customerAddress: "กรุงเทพฯ", subtotalSatang: 100, billDiscountSatang: 0, afterDiscountSatang: 100, vatRateBp: 0, vatSatang: 0, totalSatang: 100, requiresApproval: false, updatedAt: now,
});
await customer("cu-mistake", "ทดสอบ เพิ่มผิด");
await insert("customer_contact", { id: "ct1", customerId: "cu-mistake", name: "ผู้ติดต่อ", updatedAt: now }).catch(() => insert("customer_contact", { id: "ct1", customerId: "cu-mistake", name: "ผู้ติดต่อ" }));
await insert("customer_express_code", { companyId: "c1", code: "SMK01", customerId: "cu-mistake" });
await insert("customer_owner_history", { id: "h1", customerId: "cu-mistake", toUserId: sales.id, reason: "IMPORT" });
await insert("notification", { id: "n1", userId: sales.id, type: "CUSTOMER_TRANSFERRED_IN", customerId: "cu-mistake", data: {} });
await customer("cu-safe", "ทดสอบ ห้ามลบโดยฝ่ายขาย");
await customer("cu-open", "ทดสอบ มีใบเปิดอยู่");
await quotation("0001", "cu-open", "SENT");
await customer("cu-history", "ทดสอบ มีประวัติ", { type: "JURISTIC", taxId: "0105561234560", nextFollowupOn: now });
await quotation("0002", "cu-history", "CANCELLED");
await insert("customer_transfer_request", { id: "r1", customerId: "cu-history", requesterId: other.id, fromOwnerId: sales.id, reason: "ขอรับดูแล" });
await customer("cu-lost", "ทดสอบ เสียลูกค้า", { status: "LOST", lostReason: "OTHER", lostNote: "x", lostAt: now });

// ── our server, production build ──
const web = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "3100"], {
  cwd: PROJECT,
  env: {
    ...process.env, NODE_ENV: "production", ALLOW_INCOMPLETE_ENV: "1", DATABASE_URL: dbUrl.href, BETTER_AUTH_SECRET: AUTH_SECRET, APP_URL: BASE, BETTER_AUTH_URL: BASE, CRON_SECRET: CRON, RESEND_API_KEY: "", STORAGE_DIR: `${PROJECT}/storage`,
  },
});
let log = "";
web.stdout.on("data", (d) => (log += d));
web.stderr.on("data", (d) => (log += d));

const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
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
const statusOf = (id) => one(`select status::text s, "disabledAt" at, "disabledReason" why, "nextFollowupOn" nxt from customer where id = $1`, [id]);
const open = (page, path) => page.goto(`${BASE}${path}`, { waitUntil: "networkidle2" });
const button = (page, label) => page.evaluate((l) => { const b = [...document.querySelectorAll("button")].find((x) => x.innerText.trim() === l && x.offsetParent !== null); return b ? (b.disabled ? "disabled" : "enabled") : "none"; }, label);
const confirm = async (page, label) => { await page.waitForSelector("[role=dialog]"); await click(page, label, "[role=dialog]"); };
async function disable(page, id, reason) {
  await open(page, `/customers/${id}`);
  await click(page, "ปิดใช้งาน");
  await page.waitForSelector("#disable-reason");
  await page.type("#disable-reason", reason);
  await confirm(page, "ปิดใช้งาน");
  return until(async () => (await statusOf(id)).s === "DISABLED");
}

try {
  if (!(await until(() => fetch(`${BASE}/api/health`).then((r) => r.ok, () => false), 30000))) throw new Error(`server did not start\n${log}`);
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  const ad = await signedInPage(admin);
  const sa = await signedInPage(sales);
  // the server actions behind the buttons, to call them again as someone else
  const calls = [];
  ad.on("request", (r) => { const a = r.headers()["next-action"]; if (a) calls.push({ action: a, body: r.postData(), type: r.headers()["content-type"] }); });
  const replay = async (page, call, body) => {
    await open(page, "/customers");
    return page.evaluate(async (c, b) => (await fetch("/customers", { method: "POST", headers: { "next-action": c.action, "content-type": c.type, accept: "text/x-component" }, body: b })).text(), call, body);
  };

  // ── delete: only for a customer that was never used ──
  await open(ad, "/customers/cu-history");
  check("a customer with history has no delete button, and the page says why", (await button(ad, "ลบลูกค้า")) === "none" && (await text(ad)).includes("ลบไม่ได้ เพราะลูกค้ารายนี้มีประวัติแล้ว"));
  await open(ad, "/customers/cu-mistake");
  await shot(ad, "customer-unused");
  await click(ad, "ลบลูกค้า");
  await ad.waitForSelector("[role=dialog]");
  check("deleting a customer with an Express code warns that an import brings it back", (await text(ad)).includes("ระบบจะสร้างขึ้นมาใหม่"));
  await sleep(400);
  await shot(ad, "customer-delete-dialog");
  await click(ad, "ยกเลิก", "[role=dialog]");
  check("cancel keeps the customer", !!(await statusOf("cu-mistake")));
  await sleep(400);
  await click(ad, "ลบลูกค้า");
  calls.length = 0;
  await confirm(ad, "ลบถาวร");
  check("delete removes the customer", !!(await until(async () => !(await statusOf("cu-mistake")))));
  check("…back on the list with a message", !!(await until(async () => (await text(ad)).includes("ลบลูกค้าเรียบร้อยแล้ว"))) && new URL(ad.url()).pathname === "/customers");
  const left = await one(`select (select count(*) from customer_contact where "customerId" = 'cu-mistake') + (select count(*) from customer_express_code where "customerId" = 'cu-mistake') + (select count(*) from notification where "customerId" = 'cu-mistake') n`);
  check("…with its contacts, codes and bells", Number(left.n) === 0);
  const log1 = await one(`select "actorId", before from audit_log where action = 'customer.delete' and "entityId" = 'cu-mistake'`);
  check("…and what was deleted is in the audit log", log1?.actorId === admin.id && log1.before.name === "ทดสอบ เพิ่มผิด" && log1.before.contacts.length === 1);
  const del = calls.find((c) => c.body?.includes("cu-mistake"));
  if (!del) throw new Error("delete request not captured");
  await replay(ad, del, del.body.replaceAll("cu-mistake", "cu-history"));
  check("calling delete directly for a customer with history is refused", !!(await statusOf("cu-history")));
  await replay(sa, del, del.body.replaceAll("cu-mistake", "cu-safe"));
  check("a salesperson calling delete directly is refused", !!(await statusOf("cu-safe")));
  await replay(ad, del, del.body.replaceAll("cu-mistake", "cu-safe"));
  check("…while the same call by an admin works (the test calls it correctly)", !(await statusOf("cu-safe")));

  // ── switching off ──
  await open(ad, "/customers/cu-open");
  check("an open quotation blocks switching off, with the reason", (await button(ad, "ปิดใช้งาน")) === "disabled" && (await text(ad)).includes("ใบเสนอราคาที่ยังไม่จบ 1 ใบ"));
  await shot(ad, "customer-open-quotation");
  calls.length = 0;
  check("a customer with history can be switched off", !!(await disable(ad, "cu-history", "เลิกกิจการ")));
  const off = await statusOf("cu-history");
  check("…reason and time kept, next follow-up cleared", off.why === "เลิกกิจการ" && !!off.at && off.nxt === null);
  const r = await one(`select status::text s, "decidedById" by from customer_transfer_request where id = 'r1'`);
  check("…an open takeover request is rejected and the requester told", r.s === "REJECTED" && r.by === admin.id && !!(await one(`select 1 from notification where "userId" = $1 and type = 'TRANSFER_REJECTED'`, [other.id])));
  check("…shown on the page", !!(await until(async () => { const x = await text(ad); return x.includes("เหตุผล: เลิกกิจการ") && x.includes("เปิดใช้งานอีกครั้ง"); })));
  check("…without the owner form or a second disable button", (await button(ad, "เปลี่ยนผู้ดูแล")) === "none" && (await button(ad, "ปิดใช้งาน")) === "none");
  await sleep(500);
  await shot(ad, "customer-disabled");
  const dis = calls.find((c) => c.body?.includes("cu-history"));
  if (!dis) throw new Error("disable request not captured");
  await replay(ad, dis, dis.body.replaceAll("cu-history", "cu-open"));
  check("calling disable directly with an open quotation is refused", (await statusOf("cu-open")).s === "ACTIVE");
  await replay(sa, dis, dis.body.replaceAll("cu-history", "cu-lost"));
  check("a salesperson calling disable directly is refused", (await statusOf("cu-lost")).s === "LOST");

  // ── where a switched-off customer shows ──
  const lists = async (page, path) => { await open(page, path); return (await page.evaluate(() => document.querySelector("main, body").innerText)).includes("ทดสอบ มีประวัติ"); };
  check("not in the everyday lists", !(await lists(ad, "/customers?scope=all")) && !(await lists(sa, "/customers")));
  check("in the managers' Disabled tab", await lists(ad, "/customers?scope=disabled"));
  await shot(ad, "customers-disabled-tab");
  check("a search finds it, marked as disabled", (await lists(sa, "/customers?q=" + encodeURIComponent("มีประวัติ"))) && (await text(sa)).includes("ปิดใช้งาน"));
  check("salespeople have no Disabled tab", !(await sa.evaluate(() => [...document.querySelectorAll("nav a")].some((a) => a.href.includes("scope=disabled")))) && !(await lists(sa, "/customers?scope=disabled")));
  await open(sa, "/customers/cu-history");
  check("its owner sees the reason but cannot edit, quote, switch on or delete", (await text(sa)).includes("เหตุผล: เลิกกิจการ") && (await sa.evaluate(() => document.querySelector("#edit fieldset").disabled)) && !(await text(sa)).includes("สร้างใบเสนอราคา\n") && (await button(sa, "เปิดใช้งานอีกครั้ง")) === "none" && !(await text(sa)).includes("ลบลูกค้า"));
  await open(sa, "/quotations/new");
  await sa.type("input[placeholder^='ค้นหาชื่อลูกค้า']", "ทดสอบ");
  const offered = await until(() => sa.evaluate(() => { const o = [...document.querySelectorAll("[role=option]")].map((x) => x.innerText); return o.length && o; }));
  check("not offered when making a quotation", offered.some((x) => x.includes("มีใบเปิดอยู่")) && !offered.some((x) => x.includes("มีประวัติ")));
  await open(sa, "/customers/new");
  await sa.type("input[name=name]", "บริษัท ใหม่ จำกัด");
  await sa.type("input[name=taxId]", "0105561234560");
  await sa.type("textarea[name=address]", "กรุงเทพฯ");
  await click(sa, "บันทึก");
  check("adding it again says it exists but is disabled", !!(await until(async () => (await text(sa)).includes("ปิดใช้งานอยู่ โปรดให้ผู้บริหาร"))));

  // ── switching on again ──
  await open(ad, "/customers/cu-history");
  await click(ad, "เปิดใช้งานอีกครั้ง");
  check("switching on again restores it", !!(await until(async () => { const x = await statusOf("cu-history"); return x.s === "ACTIVE" && !x.at && !x.why; })));
  await replay(ad, dis, dis.body.replaceAll("cu-history", "cu-lost"));
  check("the direct disable call refused above works for an admin", (await statusOf("cu-lost")).s === "DISABLED");
  await open(ad, "/customers/cu-lost");
  await click(ad, "เปิดใช้งานอีกครั้ง");
  check("a lost customer comes back as lost", !!(await until(async () => (await statusOf("cu-lost")).s === "LOST")));
  await open(ad, "/audit");
  check("the history page names the actions", await text(ad).then((x) => ["ปิดใช้งานลูกค้า", "เปิดใช้งานลูกค้า", "ลบลูกค้า"].every((a) => x.includes(a))));

  await ad.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await open(ad, "/customers/cu-lost");
  check("on a phone nothing overflows", await ad.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot(ad, "customer-phone");
} catch (e) {
  check("test ran to the end", false, e.stack);
  console.log(log.slice(-2000));
} finally {
  await browser?.close();
  web.kill();
  await db.end();
  await adminDb.query(`drop database ${DB_NAME} with (force)`);
  await adminDb.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
