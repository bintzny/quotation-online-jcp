-- CreateTable
CREATE TABLE "product_unit" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "listPriceSatang" INTEGER NOT NULL,
    "minPriceSatang" INTEGER,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "product_unit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "product_unit_productId_unit_key" ON "product_unit"("productId", "unit");

-- AddForeignKey
ALTER TABLE "product_unit" ADD CONSTRAINT "product_unit_productId_fkey" FOREIGN KEY ("productId") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- At most one primary unit per product
CREATE UNIQUE INDEX "product_unit_one_primary" ON "product_unit"("productId") WHERE "isPrimary";

-- Existing products: their unit and prices become the primary unit
INSERT INTO "product_unit" ("id", "productId", "unit", "listPriceSatang", "minPriceSatang", "isPrimary", "updatedAt")
SELECT 'pu' || "id", "id", "unit", "listPriceSatang", "minPriceSatang", true, CURRENT_TIMESTAMP FROM "product";
