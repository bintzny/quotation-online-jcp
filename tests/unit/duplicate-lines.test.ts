import { describe, expect, it } from "vitest";
import { findDuplicateLines } from "@/server/domain/duplicate-lines";

const product = (productId: string, unit = "ม้วน") => ({ productId, name: "x", unit });
const custom = (name: string, unit = "ชิ้น") => ({ name, unit });

describe("findDuplicateLines", () => {
  it("points each repeated product at the other lines that have it", () => {
    expect(findDuplicateLines([product("a"), product("b"), product("a"), product("a")])).toEqual([[3, 4], [], [1, 4], [1, 3]]);
  });
  it("does not flag the same product in another unit", () => {
    expect(findDuplicateLines([product("a", "ม้วน"), product("a", "ลัง")])).toEqual([[], []]);
  });
  it("compares typed lines by name and unit, ignoring case and spacing", () => {
    expect(findDuplicateLines([custom("ค่าขนส่ง  Express"), custom(" ค่าขนส่ง express "), custom("ค่าขนส่ง express", "เที่ยว")])).toEqual([[2], [1], []]);
  });
  it("ignores typed lines that have no name yet, and never matches them with products", () => {
    expect(findDuplicateLines([custom(""), custom(" "), custom("x", "ม้วน"), product("a")])).toEqual([[], [], [], []]);
  });
});
