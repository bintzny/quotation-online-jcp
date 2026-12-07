import "server-only";
import type { Prisma } from "@/generated/prisma/client";

type Tx = Prisma.TransactionClient;

/**
 * Keep the product's primary unit row equal to Product.unit / listPriceSatang / minPriceSatang.
 * A non-primary row that already uses the new primary unit's name is dropped (the primary replaces it).
 */
export async function syncPrimaryUnit(
  tx: Tx,
  productId: string,
  input: { unit: string; listPriceSatang: number; minPriceSatang: number | null },
) {
  // Pick the three fields: callers may pass a whole import row, and Prisma rejects unknown keys.
  const v = { unit: input.unit, listPriceSatang: input.listPriceSatang, minPriceSatang: input.minPriceSatang };
  await tx.productUnit.deleteMany({ where: { productId, unit: v.unit, isPrimary: false } });
  const existing = await tx.productUnit.findFirst({ where: { productId, isPrimary: true }, select: { id: true } });
  if (existing) {
    await tx.productUnit.update({ where: { id: existing.id }, data: v });
  } else {
    await tx.productUnit.create({ data: { productId, isPrimary: true, ...v } });
  }
}
