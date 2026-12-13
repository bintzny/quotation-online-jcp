// Quotation PDF as HTML (pure: data in, HTML string out; printed by Chrome in render.ts).
// Every value from the database is escaped. The page runs with JavaScript off and no network,
// so images (logo, signature) and fonts arrive as data: URIs.
import { bahtText } from "@/server/domain/baht-text";
import { bahtTextEn } from "@/server/domain/english-amount";
import { formatSatang, basisPointsToPercent } from "@/server/domain/money";
import { formatQuantity } from "@/server/domain/pricing";

export type DocLang = "th" | "en";

export type QuotationDocument = {
  lang: DocLang;
  watermark: "draft" | "cancelled" | null;
  number: string; // as printed, with -R1 for revisions
  issueDate: string; // YYYY-MM-DD (Bangkok calendar date)
  validUntil: string;
  validityDays: number;
  creditDays: number;
  company: {
    name: string; address: string; taxId: string; branchCode: string;
    phone: string | null; email: string | null; website: string | null; logo: string | null; // data URI
    isoFormCode?: string | null; // absent in snapshots saved before the field existed
  };
  customer: {
    name: string; address: string; taxId: string | null; branchCode: string; branchName: string | null;
    contactName: string | null; contactPhone: string | null; contactEmail: string | null;
  };
  items: {
    code: string | null; name: string; quantityMilli: number; unit: string; unitPriceSatang: number;
    discountType: "NONE" | "PERCENT" | "AMOUNT"; discountValue: number; discountSatang: number; netSatang: number;
    packSize?: string | null; // absent in snapshots saved before the field existed
  }[];
  subtotalSatang: number;
  billDiscountType: "NONE" | "PERCENT" | "AMOUNT";
  billDiscountValue: number;
  billDiscountSatang: number;
  afterDiscountSatang: number;
  vatRateBp: number;
  vatSatang: number;
  totalSatang: number;
  note: string | null;
  terms: string | null;
  seller: { name: string; phone: string | null; email: string; signature: string | null }; // data URI
};

const LABELS = {
  th: {
    title: "ใบเสนอราคา", titleAlt: "Quotation", taxId: "เลขประจำตัวผู้เสียภาษี", headOffice: "สำนักงานใหญ่",
    branch: (c: string) => `สาขาที่ ${c}`, tel: "โทร", email: "อีเมล", customer: "ลูกค้า", contact: "ผู้ติดต่อ",
    number: "เลขที่", date: "วันที่", validUntil: "ยืนราคาถึง", validity: (d: number) => `${d} วัน`, payment: "เงื่อนไขการชำระเงิน",
    credit: (d: number) => `เครดิต ${d} วัน`, cash: "เงินสด", seller: "พนักงานขาย",
    packSize: "ขนาดบรรจุ",
    no: "ลำดับ", code: "รหัส", item: "รายการ", qty: "จำนวน", unit: "หน่วย", price: "ราคา/หน่วย", discount: "ส่วนลด", amount: "จำนวนเงิน",
    subtotal: "รวมเป็นเงิน", billDiscount: "ส่วนลดท้ายบิล", afterDiscount: "ยอดหลังหักส่วนลด", vat: (r: string) => `ภาษีมูลค่าเพิ่ม ${r}%`,
    total: "ยอดรวมทั้งสิ้น", words: "ยอดรวมเป็นตัวอักษร", note: "หมายเหตุ", terms: "เงื่อนไข",
    offeredBy: "ผู้เสนอราคา", acceptedBy: "ผู้อนุมัติสั่งซื้อ", signDate: "วันที่", draft: "ฉบับร่าง", cancelled: "ยกเลิก",
  },
  en: {
    title: "Quotation", titleAlt: "ใบเสนอราคา", taxId: "Tax ID", headOffice: "Head office",
    branch: (c: string) => `Branch ${c}`, tel: "Tel", email: "Email", customer: "Customer", contact: "Attention",
    number: "No.", date: "Date", validUntil: "Valid until", validity: (d: number) => `${d} days`, payment: "Payment terms",
    credit: (d: number) => `${d} days credit`, cash: "Cash", seller: "Salesperson",
    packSize: "Packing",
    no: "No.", code: "Code", item: "Description", qty: "Qty", unit: "Unit", price: "Unit price", discount: "Discount", amount: "Amount",
    subtotal: "Subtotal", billDiscount: "Discount", afterDiscount: "After discount", vat: (r: string) => `VAT ${r}%`,
    total: "Grand total", words: "Amount in words", note: "Note", terms: "Terms and conditions",
    offeredBy: "Offered by", acceptedBy: "Accepted by (customer)", signDate: "Date", draft: "DRAFT", cancelled: "CANCELLED",
  },
} as const;

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export function esc(value: string | number | null | undefined): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
}

/** Phone text where a line may break between numbers but never inside one (083-|942-2688). */
function phoneHtml(phone: string): string {
  return phone.split(/(\d[\d-]*)/).map((s, i) => (i % 2 ? `<span class="nb">${s}</span>` : esc(s))).join("");
}

/** Only data: URIs of PNG/JPEG may become an image source (no remote or script URLs). */
function imgSrc(dataUri: string | null): string | null {
  return dataUri && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(dataUri) ? dataUri : null;
}

export function formatDocDate(isoDate: string, lang: DocLang): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  return new Intl.DateTimeFormat(lang === "th" ? "th-TH" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}

function discountText(type: string, value: number, amount: number): string {
  if (type === "PERCENT") return `${basisPointsToPercent(value)}%`;
  if (type === "AMOUNT") return formatSatang(amount);
  return "";
}

export function renderQuotationHtml(doc: QuotationDocument, fontCss: string): string {
  const L = LABELS[doc.lang];
  const c = doc.company;
  const cu = doc.customer;
  const branchOf = (code: string) => (code === "00000" ? L.headOffice : L.branch(code));
  // Head office / branch goes after the name. Many customer names imported from Express already end
  // with "(สำนักงานใหญ่)" or "(สาขาที่ 00004)", so it is added only when the name does not say it.
  const withBranch = (name: string, code: string, branchName?: string | null) => {
    const inName = code === "00000" ? /สำนักงานใหญ่|สนญ|สาขา/.test(name) : name.includes(code);
    if (inName) return name;
    return `${name} (${branchOf(code)}${branchName && branchName !== "สำนักงานใหญ่" ? ` ${branchName}` : ""})`;
  };
  // A person's tax ID is their national ID (starts with 1-8); a company's starts with 0. People have no
  // head office, and some are stored as JURISTIC after the Express import, so the number decides.
  const customerHasBranch = !!cu.taxId && (cu.taxId.startsWith("0") || cu.branchCode !== "00000");
  const logo = imgSrc(c.logo);
  const signature = imgSrc(doc.seller.signature);
  const words = doc.lang === "th" ? bahtText(doc.totalSatang) : bahtTextEn(doc.totalSatang);
  const showDiscountCol = doc.items.some((i) => i.discountType !== "NONE");
  // The header shows the salesperson's email (the customer replies to them); the company's is the fallback.
  const contactEmail = doc.seller.email || c.email;
  const companyContact = [c.phone && `${L.tel} ${phoneHtml(c.phone)}`, contactEmail && `${L.email} ${esc(contactEmail)}`]
    .filter(Boolean).map((x) => `<span class="nb">${x}</span>`).join(" · "); // a long line wraps between items, never inside one

  const rows = doc.items.map((it, i) => `
      <tr>
        <td class="c">${i + 1}</td>
        <td class="code">${esc(it.code)}</td>
        <td class="desc">${esc(it.name)}${it.packSize ? `<div class="pack">${L.packSize}: ${esc(it.packSize)}</div>` : ""}</td>
        <td class="r">${esc(formatQuantity(it.quantityMilli))}</td>
        <td class="c">${esc(it.unit)}</td>
        <td class="r">${formatSatang(it.unitPriceSatang)}</td>
        ${showDiscountCol ? `<td class="r">${esc(discountText(it.discountType, it.discountValue, it.discountSatang))}</td>` : ""}
        <td class="r">${formatSatang(it.netSatang)}</td>
      </tr>`).join("");

  const watermark = doc.watermark ? `<div class="watermark">${esc(doc.watermark === "draft" ? L.draft : L.cancelled)}</div>` : "";

  return `<!doctype html>
<html lang="${doc.lang}">
<head>
<meta charset="utf-8">
<title>${esc(doc.number)}</title>
<style>
${fontCss}
@page { size: A4; margin: 12mm 12mm 16mm 12mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
/* Deep green and gold. Gold text uses a darker shade than gold lines, so small labels stay readable in print. */
:root { --green: #0f3d2b; --gold: #a9853a; --gold-text: #8a6a24; --ink: #1d2622; --muted: #54615b; --line: #dbe2dd; }
body { font-family: "Noto Sans Thai", sans-serif; font-size: 10.2pt; line-height: 1.5; color: var(--ink); font-variant-numeric: tabular-nums; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.watermark { position: fixed; top: 38%; left: 0; right: 0; text-align: center; font-size: 110pt; font-weight: 700; color: rgba(200, 30, 30, 0.13); transform: rotate(-28deg); z-index: 0; pointer-events: none; }
.content { position: relative; z-index: 1; }
header { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 5px 0 14px; border-bottom: 2px solid var(--green); position: relative; } /* top padding: Thai tone marks on the first line are clipped at the page edge without it */
header::after { content: ""; position: absolute; left: 0; right: 0; bottom: -6px; border-top: 1px solid var(--gold); }
.company { display: flex; gap: 16px; align-items: center; min-width: 0; }
.company img { max-height: 88px; max-width: 130px; object-fit: contain; flex-shrink: 0; }
.company .name { font-size: 12.4pt; font-weight: 700; color: var(--green); line-height: 1.5; }
.company .meta { font-size: 8.8pt; color: var(--muted); white-space: pre-line; }
.doc-title { text-align: right; flex-shrink: 0; }
.doc-title .t1 { font-size: 21pt; font-weight: 600; color: var(--green); line-height: 1.5; }
.doc-title .t2 { font-size: 10.5pt; font-weight: 500; color: var(--gold-text); letter-spacing: 0.5px; }
.info { display: grid; grid-template-columns: 1.4fr 1fr; gap: 32px; margin: 22px 0 16px; }
.label { font-size: 9.2pt; font-weight: 600; color: var(--gold-text); }
.strong { font-weight: 600; }
.info .label + .strong { font-size: 11.2pt; }
.pre { white-space: pre-line; }
.nb { white-space: nowrap; }
table.kv { width: 100%; border-collapse: collapse; }
table.kv td { padding: 1px 0; vertical-align: baseline; }
table.kv td:first-child { color: var(--muted); font-size: 9.4pt; white-space: nowrap; width: 1%; padding-right: 16px; }
table.items { width: 100%; border-collapse: collapse; }
table.items thead { display: table-header-group; }
table.items th { background: var(--green); color: #fff; padding: 6px 7px; font-weight: 500; font-size: 9.4pt; white-space: nowrap; }
table.items th.l { text-align: left; } table.items th.r { text-align: right; }
table.items td { border-bottom: 1px solid var(--line); padding: 5px 7px; vertical-align: top; }
table.items tbody tr:last-child td { border-bottom-color: var(--green); }
table.items tr { page-break-inside: avoid; }
td.c { text-align: center; } td.r { text-align: right; white-space: nowrap; } table.items td.code { font-size: 9pt; padding-top: 6px; white-space: nowrap; }
td.desc { word-break: break-word; } td.desc .pack { font-size: 8.8pt; color: var(--muted); }
.summary { display: grid; grid-template-columns: 1fr 290px; gap: 24px; margin-top: 4px; page-break-inside: avoid; }
table.totals { width: 100%; border-collapse: collapse; }
table.totals td { padding: 4px 7px; }
table.totals tr.grand td { font-weight: 600; background: var(--green); color: #fff; font-size: 12.4pt; border-top: 2px solid var(--gold); }
/* The amount in words sits at the bottom, level with the grand total. The grand row has a fixed
   height so that a long note stretches the rows above it instead. */
table.totals tr.grand { height: 40px; }
.summary .left { display: flex; flex-direction: column; gap: 10px; padding-top: 6px; }
.in-words { margin-top: auto; padding-bottom: 8px; }
.words { font-weight: 600; font-size: 10.8pt; }
.terms { margin-top: 16px; page-break-inside: avoid; }
.signs { display: grid; grid-template-columns: 1fr 1fr; gap: 0 24px; margin-top: 22px; page-break-inside: avoid; }
.sign { text-align: center; }
.sign .img { height: 52px; display: flex; align-items: flex-end; justify-content: center; }
.sign .img img { max-height: 52px; max-width: 180px; object-fit: contain; }
.sign .line { font-weight: 500; }
.sign .line::before { content: ""; display: block; width: 200px; margin: 2px auto 4px; border-top: 1px solid #87928c; } /* about 5 cm, whatever the name's length */
.sign .small { font-size: 9pt; color: var(--muted); }
.iso-code { grid-column: 1 / -1; text-align: right; font-size: 8pt; color: var(--muted); margin: 8px 0 0; } /* inside .signs, so it never lands alone on a new page */
</style>
</head>
<body>
${watermark}
<div class="content">
<header>
  <div class="company">
    ${logo ? `<img src="${logo}" alt="">` : ""}
    <div>
      <div class="name">${esc(withBranch(c.name, c.branchCode))}</div>
      <div class="meta">${esc(c.address)}</div>
      <div class="meta">${L.taxId} ${esc(c.taxId)}</div>
      ${companyContact ? `<div class="meta">${companyContact}</div>` : ""}
      ${c.website ? `<div class="meta">${esc(c.website)}</div>` : ""}
    </div>
  </div>
  <div class="doc-title"><div class="t1">${L.title}</div><div class="t2">${L.titleAlt}</div></div>
</header>

<section class="info">
  <div>
    <div class="label">${L.customer}</div>
    <div class="strong">${esc(customerHasBranch ? withBranch(cu.name, cu.branchCode, cu.branchName) : cu.name)}</div>
    <div class="pre">${esc(cu.address)}</div>
    ${cu.taxId ? `<div>${L.taxId} ${esc(cu.taxId)}</div>` : ""}
    ${cu.contactName ? `<div>${L.contact}: ${esc(cu.contactName)}${cu.contactPhone ? ` · ${L.tel} ${phoneHtml(cu.contactPhone)}` : ""}${cu.contactEmail ? ` · ${esc(cu.contactEmail)}` : ""}</div>` : ""}
  </div>
  <div>
    <table class="kv">
      <tr><td>${L.number}</td><td class="strong">${esc(doc.number)}</td></tr>
      <tr><td>${L.date}</td><td>${esc(formatDocDate(doc.issueDate, doc.lang))}</td></tr>
      <tr><td>${L.validUntil}</td><td>${esc(formatDocDate(doc.validUntil, doc.lang))} <span class="nb">(${esc(L.validity(doc.validityDays))})</span></td></tr>
      <tr><td>${L.payment}</td><td>${esc(doc.creditDays === 0 ? L.cash : L.credit(doc.creditDays))}</td></tr>
      <tr><td>${L.seller}</td><td>${esc(doc.seller.name)}</td></tr>
      ${doc.seller.phone ? `<tr><td>${L.tel}</td><td>${phoneHtml(doc.seller.phone)}</td></tr>` : ""}
    </table>
  </div>
</section>

<table class="items">
  <thead>
    <tr>
      <th style="width:6%">${L.no}</th>
      <th class="l" style="width:12%">${L.code}</th>
      <th class="l">${L.item}</th>
      <th class="r" style="width:9%">${L.qty}</th>
      <th style="width:8%">${L.unit}</th>
      <th class="r" style="width:12%">${L.price}</th>
      ${showDiscountCol ? `<th class="r" style="width:10%">${L.discount}</th>` : ""}
      <th class="r" style="width:13%">${L.amount}</th>
    </tr>
  </thead>
  <tbody>${rows}
  </tbody>
</table>

<section class="summary">
  <div class="left">
    ${doc.note ? `<div><div class="label">${L.note}</div><div class="pre">${esc(doc.note)}</div></div>` : ""}
    <div class="in-words"><div class="label">${L.words}</div><div class="words">${esc(words)}</div></div>
  </div>
  <table class="totals">
    <tr><td>${L.subtotal}</td><td class="r">${formatSatang(doc.subtotalSatang)}</td></tr>
    ${doc.billDiscountSatang > 0 ? `<tr><td>${L.billDiscount}${doc.billDiscountType === "PERCENT" ? ` ${basisPointsToPercent(doc.billDiscountValue)}%` : ""}</td><td class="r">${formatSatang(doc.billDiscountSatang)}</td></tr>
    <tr><td>${L.afterDiscount}</td><td class="r">${formatSatang(doc.afterDiscountSatang)}</td></tr>` : ""}
    ${doc.vatRateBp > 0 ? `<tr><td>${L.vat(String(doc.vatRateBp / 100))}</td><td class="r">${formatSatang(doc.vatSatang)}</td></tr>` : ""}
    <tr class="grand"><td>${L.total}</td><td class="r">${formatSatang(doc.totalSatang)}</td></tr>
  </table>
</section>

${doc.terms ? `<section class="terms"><div class="label">${L.terms}</div><div class="pre">${esc(doc.terms)}</div></section>` : ""}

<section class="signs">
  <div class="sign">
    <div class="img">${signature ? `<img src="${signature}" alt="">` : ""}</div>
    <div class="line">${esc(doc.seller.name)}</div>
    <div class="small">${L.offeredBy}</div>
    <div class="small">${L.signDate} ${esc(formatDocDate(doc.issueDate, doc.lang))}</div>
  </div>
  <div class="sign">
    <div class="img"></div>
    <div class="line">&nbsp;</div>
    <div class="small">${L.acceptedBy}</div>
    <div class="small">${L.signDate} ........../........../..........</div>
  </div>
  ${doc.company.isoFormCode ? `<p class="iso-code">${esc(doc.company.isoFormCode)}</p>` : ""}
</section>
</div>
</body>
</html>`;
}
