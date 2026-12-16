-- A customer with history cannot be deleted; a manager switches it off instead.
ALTER TYPE "CustomerStatus" ADD VALUE 'DISABLED';

ALTER TABLE "customer" ADD COLUMN "disabledAt" TIMESTAMPTZ(3),
ADD COLUMN "disabledReason" TEXT;

-- Compared as text: a new enum value cannot be used in the transaction that adds it.
ALTER TABLE "customer" ADD CONSTRAINT "customer_disabled_check" CHECK (
  ("status"::text = 'DISABLED') = ("disabledAt" IS NOT NULL)
  AND ("status"::text <> 'DISABLED' OR btrim(coalesce("disabledReason", '')) <> '')
);
