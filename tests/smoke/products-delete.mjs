// Run:  npm run build   then   node --env-file=.env tests/smoke/products-delete.mjs [folder for screenshots]
// Deleting products that were never quoted, and importing a product file without reopening closed products.
// Starts its own production server on :3100 with its own throwaway database on the same PostgreSQL
// server as DATABASE_URL (dropped at the end), so the development data is never read or changed.
import crypto from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROJECT = fileURLToPath(new URL("../..", import.meta.url)).replace(/[\\/]$/, "");
const req = createRequire(`${PROJECT}/package.json`);
const pg = req("pg");
const ExcelJS = req("exceljs");
const puppeteer = await import(new URL("../../node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js", import.meta.url)).then((m) => m.default);
const BASE = "http://localhost:3100";
const CRON = "smoke-cron-secret-0123456789-0123456789";
const SHOTS = process.argv[2];
const AUTH_SECRET = "smoke-auth-secret-0123456789-0123456789";
const DB_NAME = `quotation_product_smoke_${crypto.randomBytes(4).toString("hex")}`;
const dbUrl = new URL(process.env.DATABASE_URL);
dbUrl.pathname = `/${DB_NAME}`;
const results = [];
const check = (name, ok, extra = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(200); } }

// ── throwaway database: users, and one product per situation ──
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
  sales: { id: "u-sales", name: "พนักงานขาย ทดสอบ", role: "sales", token: crypto.randomUUID() },
  admin: { id: "u-admin", name: "ผู้ดูแล ทดสอบ", role: "admin", token: crypto.randomUUID() },
};
for (const p of Object.values(people)) {
  await insert('"user"', { id: p.id, name: p.name, email: `${p.id}@example.com`, role: p.role, companyId: "c1", mustChangePassword: false, twoFactorEnabled: p.role !== "sales", updatedAt: now });
  await insert("session", { id: `s-${p.id}`, token: p.token, userId: p.id, expiresAt: new Date(Date.now() + 3_600_000), updatedAt: now });
}
const { sales, admin } = people;
async function product(id, code, extra = {}) {
  await insert("product", { id, code, name: `สินค้า ${code}`, unit: "ม้วน", listPriceSatang: 8500, minPriceSatang: 8000, updatedAt: now, ...extra });
  await insert("product_unit", { id: `${id}-u1`, productId: id, unit: "ม้วน", listPriceSatang: 8500, minPriceSatang: 8000, isPrimary: true, updatedAt: now });
}
await product("p-mistake", "SMK-MISTAKE");
await insert("product_unit", { id: "p-mistake-u2", productId: "p-mistake", unit: "ลัง", listPriceSatang: 600000, minPriceSatang: 580000, updatedAt: now });
await product("p-safe", "SMK-SAFE");
await product("p-quoted", "SMK-QUOTED");
await product("p-closed", "SMK-CLOSED", { active: false });
await product("p-reopen", "SMK-REOPEN", { active: false });
await product("p-open", "SMK-OPEN");
await insert("customer", { id: "cu1", type: "INDIVIDUAL", name: "ลูกค้า ทดสอบ", address: "กรุงเทพฯ", ownerId: sales.id, updatedAt: now });
await insert("quotation", {
  id: "q1", number: "QT-SMK-9912-0001", companyId: "c1", customerId: "cu1", ownerId: sales.id, createdById: sales.id, status: "CANCELLED", issueDate: now, validityDays: 30, validUntil: new Date(Date.now() + 30 * 86_400_000), creditDays: 0,
  customerName: "ทดสอบ", customerBranchCode: "00000", customerAddress: "กรุงเทพฯ", subtotalSatang: 8500, billDiscountSatang: 0, afterDiscountSatang: 8500, vatRateBp: 0, vatSatang: 0, totalSatang: 8500, requiresApproval: false, updatedAt: now,
});
await insert("quotation_item", {
  id: "i1", quotationId: "q1", position: 1, productId: "p-quoted", productCode: "SMK-QUOTED", name: "สินค้า SMK-QUOTED", unit: "ม้วน",
  quantityMilli: 1000, unitPriceSatang: 8500, discountSatang: 0, netSatang: 8500, billShareSatang: 0,
});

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
const productOf = (id) => one(`select code, active, "listPriceSatang" price from product where id = $1`, [id]);
const byCode = (code) => one(`select id, active, "listPriceSatang" price from product where code = $1`, [code]);
const open = (page, path) => page.goto(`${BASE}${path}`, { waitUntil: "networkidle2" });
const button = (page, label) => page.evaluate((l) => { const b = [...document.querySelectorAll("button")].find((x) => x.innerText.trim() === l && x.offsetParent !== null); return b ? (b.disabled ? "disabled" : "enabled") : "none"; }, label);
const confirm = async (page, label) => { await page.waitForSelector("[role=dialog]"); await click(page, label, "[role=dialog]"); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "product-smoke-"));
/** rows: [code, list price, on sale]; with no third value anywhere the column itself is left out */
async function productFile(name, rows) {
  const withActive = rows.some((r) => r.length > 2);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("สินค้า");
  ws.addRow(["รหัสสินค้า", "ชื่อสินค้า", "หน่วย", "ราคาปกติ (บาท ก่อน VAT)", "ราคาขั้นต่ำ (บาท ก่อน VAT)", ...(withActive ? ["เปิดขาย (ใช่/ไม่ใช่)"] : [])]);
  ws.addRow([]); // the template keeps its example here
  for (const [code, price, active] of rows) ws.addRow([code, `สินค้า ${code}`, "ม้วน", price, 80, ...(withActive ? [active] : [])]);
  const file = path.join(tmp, name);
  await wb.xlsx.writeFile(file);
  return file;
}
/** The product card of the import page: choose the file, check it, then confirm. */
async function importProducts(page, file) {
  await open(page, "/admin/import");
  const input = await page.evaluateHandle(() => document.querySelector("a[href='/api/templates/products']").closest("[data-slot=card]").querySelector("input[type=file]"));
  await input.uploadFile(file);
  const press = (label) => until(() => page.evaluate((l) => {
    const b = [...document.querySelector("a[href='/api/templates/products']").closest("[data-slot=card]").querySelectorAll("button")].find((x) => x.innerText.trim() === l && !x.disabled);
    if (b) b.click();
    return !!b;
  }, label));
  if (!(await press("ตรวจสอบไฟล์"))) throw new Error("no check button");
  if (!(await press("ยืนยันนำเข้า"))) throw new Error(`no confirm button\n${await text(page)}`);
  return until(async () => (await text(page)).includes("นำเข้าเรียบร้อย"));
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
    await open(page, "/products");
    return page.evaluate(async (c, b) => (await fetch("/products", { method: "POST", headers: { "next-action": c.action, "content-type": c.type, accept: "text/x-component" }, body: b })).text(), call, body);
  };

  // ── delete: only for a product that was never quoted ──
  await open(ad, "/products/p-quoted");
  check("a quoted product has no delete button; the page says why and what to do instead", (await button(ad, "ลบสินค้า")) === "none" && (await text(ad)).includes("ลบไม่ได้ เพราะสินค้านี้เคยอยู่ในใบเสนอราคาแล้ว หากไม่ต้องการขายต่อ"));
  await shot(ad, "product-quoted");
  await open(ad, "/products/p-mistake");
  await shot(ad, "product-unused");
  await click(ad, "ลบสินค้า");
  await ad.waitForSelector("[role=dialog]");
  check("the dialog names the product and warns that an import brings it back", await text(ad).then((x) => x.includes("SMK-MISTAKE \"สินค้า SMK-MISTAKE\"") && x.includes("ระบบจะสร้างขึ้นมาใหม่")));
  await sleep(400);
  await shot(ad, "product-delete-dialog");
  await click(ad, "ยกเลิก", "[role=dialog]");
  check("cancel keeps the product", !!(await productOf("p-mistake")));
  await sleep(400);
  await click(ad, "ลบสินค้า");
  calls.length = 0;
  await confirm(ad, "ลบถาวร");
  check("delete removes the product", !!(await until(async () => !(await productOf("p-mistake")))));
  check("…back on the list with a message", !!(await until(async () => (await text(ad)).includes("ลบสินค้าเรียบร้อยแล้ว"))) && new URL(ad.url()).pathname === "/products");
  check("…with its units", Number((await one(`select count(*) n from product_unit where "productId" = 'p-mistake'`)).n) === 0);
  const log1 = await one(`select "actorId", before from audit_log where action = 'product.delete' and "entityId" = 'p-mistake'`);
  check("…and what was deleted is in the audit log", log1?.actorId === admin.id && log1.before.code === "SMK-MISTAKE" && log1.before.units.length === 2);
  const del = calls.find((c) => c.body?.includes("p-mistake"));
  if (!del) throw new Error("delete request not captured");
  await replay(ad, del, del.body.replaceAll("p-mistake", "p-quoted"));
  check("calling delete directly for a quoted product is refused", !!(await productOf("p-quoted")) && (await one("select \"productId\" p from quotation_item where id = 'i1'")).p === "p-quoted");
  await replay(sa, del, del.body.replaceAll("p-mistake", "p-safe"));
  check("a salesperson calling delete directly is refused", !!(await productOf("p-safe")));
  await replay(ad, del, del.body.replaceAll("p-mistake", "p-safe"));
  check("…while the same call by an admin works (the test calls it correctly)", !(await productOf("p-safe")));
  await open(sa, "/products/p-open");
  check("a salesperson cannot open the product page", (await button(sa, "ลบสินค้า")) === "none" && !(await text(sa)).includes("แก้ไขสินค้า"));
  await open(ad, "/audit");
  check("the history page names the action", (await text(ad)).includes("ลบสินค้า"));

  // ── import: closed products stay closed unless the file says otherwise ──
  check("import of a file without the on-sale column", !!(await importProducts(ad, await productFile("old.xlsx", [["SMK-CLOSED", 90], ["SMK-OPEN", 91]]))));
  const [c1, o1] = [await productOf("p-closed"), await productOf("p-open")];
  check("…updates prices but keeps each product open or closed", c1.price === 9000 && c1.active === false && o1.price === 9100 && o1.active === true);
  check("import of a file with the column", !!(await importProducts(ad, await productFile("new.xlsx", [["SMK-CLOSED", 92, ""], ["SMK-REOPEN", 93, "ใช่"], ["SMK-OPEN", 94, "ไม่ใช่"], ["SMK-NEW", 95, ""], ["SMK-NEWOFF", 96, "ไม่ใช่"], ["SMK-MISTAKE", 97, ""]]))));
  await shot(ad, "product-import");
  const c2 = await productOf("p-closed");
  check("…an empty cell keeps a closed product closed", c2.price === 9200 && c2.active === false);
  check("…\"ใช่\" opens and \"ไม่ใช่\" closes", (await productOf("p-reopen")).active === true && (await productOf("p-open")).active === false);
  check("…a new product is on sale unless the file says no", (await byCode("SMK-NEW"))?.active === true && (await byCode("SMK-NEWOFF"))?.active === false);
  check("…a deleted product still in the file is created again, as the dialog warned", (await byCode("SMK-MISTAKE"))?.active === true);

  // ── codes with the special characters used in Express ──
  const odd = ["OPP*48", "#A100", "(N)TAPE@1", "*X"];
  check("import of codes with ( ) @ * #", !!(await importProducts(ad, await productFile("codes.xlsx", [...odd, "BAD+1"].map((c) => [c, 85])))));
  check("…creates them as written and skips a code with another character", (await Promise.all(odd.map(byCode))).every(Boolean) && !(await byCode("BAD+1")));
  for (const c of odd) {
    await open(sa, "/products?q=" + encodeURIComponent(c));
    const codes = await sa.evaluate(() => [...document.querySelectorAll("tbody tr td:first-child")].map((x) => x.innerText.trim()));
    check(`…a search for ${c} finds just that product`, codes.length === 1 && codes[0] === c, codes.join(" "));
  }
  await open(ad, `/products/${(await byCode("#A100")).id}`);
  await ad.click("input[name=code]", { count: 3 });
  await ad.type("input[name=code]", "#a(100)*@");
  await click(ad, "บันทึก");
  check("the product form accepts them too", !!(await until(() => byCode("#A(100)*@"))), (await db.query("select code from product where code like '#%'")).rows.map((r) => r.code).join(" "));

  await ad.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await open(ad, "/products/p-closed");
  check("on a phone nothing overflows", await ad.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot(ad, "product-phone");
} catch (e) {
  check("test ran to the end", false, e.stack);
  console.log(log.slice(-2000));
} finally {
  await browser?.close();
  web.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
  await db.end();
  await adminDb.query(`drop database ${DB_NAME} with (force)`);
  await adminDb.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
