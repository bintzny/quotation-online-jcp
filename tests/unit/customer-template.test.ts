// The customer template as a real .xlsx: built, filled in and read back.
import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { buildTemplate, readSheet } from "@/server/excel";
import { CUSTOMER_COLUMNS, parseCustomerRow, type Column } from "@/server/domain/imports";

const AREA = ["subdistrict", "province", "postalCode"];
/** The template as it was before the area columns were added. */
const OLD_COLUMNS: Column[] = CUSTOMER_COLUMNS.filter((c) => !AREA.includes(c.key)).map((c) => ({ ...c, example: c.oldExample ?? c.example }));

async function fill(columns: Column[], row: Record<string, string | number>): Promise<File> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await buildTemplate({ sheetName: "ลูกค้า", columns, notes: ["-"] })) as unknown as ArrayBuffer);
  wb.worksheets[0].addRow(columns.map((c) => row[c.key] ?? null));
  return new File([new Uint8Array(await wb.xlsx.writeBuffer())], "customers.xlsx");
}

const customer = { type: "นิติบุคคล", name: "บริษัท ก จำกัด", taxId: "0105561234560" };

describe("customer template", () => {
  it("reads the area columns (postal code typed as a number) and skips the example row", async () => {
    const file = await fill(CUSTOMER_COLUMNS, { ...customer, address: "99 หมู่ 1", subdistrict: "ต.บ้านสวน อ.เมือง", province: "ชลบุรี", postalCode: 20000 });
    const sheet = await readSheet(file, CUSTOMER_COLUMNS);
    if (!sheet.ok) throw new Error(sheet.error);
    expect(sheet.rows).toHaveLength(1);
    const r = parseCustomerRow(sheet.rows[0].raw, sheet.rows[0].rowNumber);
    expect(r.ok && r.row.address).toBe("99 หมู่ 1 ต.บ้านสวน อ.เมือง ชลบุรี 20000");
  });
  it("still accepts the older template, and skips its example row too", async () => {
    const file = await fill(OLD_COLUMNS, { ...customer, address: "99 หมู่ 1 ชลบุรี 20000" });
    const sheet = await readSheet(file, CUSTOMER_COLUMNS);
    if (!sheet.ok) throw new Error(sheet.error);
    expect(sheet.rows.map((x) => x.raw.address)).toEqual(["99 หมู่ 1 ชลบุรี 20000"]);
  });
});
