-- ISO document control code printed on the quotation PDF (under the customer signature).
ALTER TABLE "company" ADD COLUMN "isoFormCode" TEXT;

-- All companies use the same quotation form code; admins can change it per company in settings.
UPDATE "company" SET "isoFormCode" = 'FM-SM-02 : Rev 00 : 17/02/63';
