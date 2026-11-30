-- AlterTable
ALTER TABLE "product" ADD COLUMN     "categoryCode" TEXT;

-- CreateIndex
CREATE INDEX "product_categoryCode_idx" ON "product"("categoryCode");
