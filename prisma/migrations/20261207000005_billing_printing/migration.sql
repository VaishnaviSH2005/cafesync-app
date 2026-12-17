-- Billing extras, the print-agent job queue and one-review-per-visit.
CREATE TYPE "PrintJobStatus" AS ENUM ('QUEUED', 'CLAIMED', 'DONE', 'FAILED');

ALTER TABLE "Bill"
  ADD COLUMN "serviceChargeWaived" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "voidReason" TEXT;

CREATE TABLE "PrintJob" (
  "id" UUID NOT NULL,
  "cafeId" UUID NOT NULL DEFAULT (current_setting('app.cafe_id'::text, true))::uuid,
  "printerId" UUID NOT NULL,
  "kind" TEXT NOT NULL,
  "data" TEXT NOT NULL,
  "status" "PrintJobStatus" NOT NULL DEFAULT 'QUEUED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PrintJob_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PrintJob_printerId_status_createdAt_idx" ON "PrintJob" ("printerId", "status", "createdAt");
ALTER TABLE "PrintJob" ADD CONSTRAINT "PrintJob_cafeId_fkey" FOREIGN KEY ("cafeId") REFERENCES "Cafe"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PrintJob" ADD CONSTRAINT "PrintJob_printerId_fkey" FOREIGN KEY ("printerId") REFERENCES "PrinterConfig"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PrintJob" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PrintJob" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PrintJob" USING ("cafeId" = app_current_cafe()) WITH CHECK ("cafeId" = app_current_cafe());
GRANT SELECT, INSERT, UPDATE, DELETE ON "PrintJob" TO cafeos_app;
CREATE TRIGGER "PrintJob_same_tenant_refs" BEFORE INSERT OR UPDATE ON "PrintJob"
  FOR EACH ROW EXECUTE FUNCTION assert_same_tenant('PrinterConfig', 'printerId');

CREATE UNIQUE INDEX "Feedback_one_per_visit" ON "Feedback" ("sessionId") WHERE "sessionId" IS NOT NULL;
