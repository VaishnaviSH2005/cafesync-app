-- CreateEnum
CREATE TYPE "TableShape" AS ENUM ('ROUND', 'SQUARE', 'RECT');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('PENDING', 'CONFIRMED', 'DECLINED', 'CANCELLED', 'SEATED', 'NO_SHOW', 'COMPLETED');

-- AlterTable
ALTER TABLE "Table" ADD COLUMN     "posX" DOUBLE PRECISION,
ADD COLUMN     "posY" DOUBLE PRECISION,
ADD COLUMN     "rotation" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "shape" "TableShape" NOT NULL DEFAULT 'SQUARE';

-- CreateTable
CREATE TABLE "CafePhoto" (
    "id" UUID NOT NULL,
    "cafeId" UUID NOT NULL DEFAULT (current_setting('app.cafe_id'::text, true))::uuid,
    "storageKey" TEXT NOT NULL,
    "caption" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CafePhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reservation" (
    "id" UUID NOT NULL,
    "cafeId" UUID NOT NULL DEFAULT (current_setting('app.cafe_id'::text, true))::uuid,
    "tableId" UUID NOT NULL,
    "guestName" TEXT NOT NULL,
    "guestPhone" TEXT NOT NULL,
    "partySize" INTEGER NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "declineReason" TEXT,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Reservation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CafePhoto_cafeId_sortOrder_idx" ON "CafePhoto"("cafeId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "Reservation_tokenHash_key" ON "Reservation"("tokenHash");

-- CreateIndex
CREATE INDEX "Reservation_cafeId_startsAt_idx" ON "Reservation"("cafeId", "startsAt");

-- CreateIndex
CREATE INDEX "Reservation_tableId_startsAt_idx" ON "Reservation"("tableId", "startsAt");

-- AddForeignKey
ALTER TABLE "CafePhoto" ADD CONSTRAINT "CafePhoto_cafeId_fkey" FOREIGN KEY ("cafeId") REFERENCES "Cafe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_cafeId_fkey" FOREIGN KEY ("cafeId") REFERENCES "Cafe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "Table"("id") ON DELETE NO ACTION ON UPDATE CASCADE;


-- ════════════════════════════════════════════════════════════════════════════
-- Hand-written: isolation + integrity for the new tables
-- ════════════════════════════════════════════════════════════════════════════

-- Tenant isolation (same policy as every other tenant table).
ALTER TABLE "CafePhoto"   ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CafePhoto"   FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "CafePhoto"   USING ("cafeId" = app_current_cafe()) WITH CHECK ("cafeId" = app_current_cafe());
ALTER TABLE "Reservation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Reservation" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Reservation" USING ("cafeId" = app_current_cafe()) WITH CHECK ("cafeId" = app_current_cafe());

-- A reservation may only point at a table of the same café.
CREATE TRIGGER "Reservation_same_tenant_refs" BEFORE INSERT OR UPDATE ON "Reservation"
  FOR EACH ROW EXECUTE FUNCTION assert_same_tenant('Table','tableId');

-- Double-booking is impossible, whatever the application does or however many guests click at once:
-- two live reservations for the same table can never overlap in time.
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_no_double_booking"
  EXCLUDE USING gist ("tableId" WITH =, tsrange("startsAt", "endsAt") WITH &&)
  WHERE ("status" IN ('PENDING','CONFIRMED','SEATED'));

ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_time_order" CHECK ("endsAt" > "startsAt" AND "endsAt" - "startsAt" <= interval '8 hours'),
                          ADD CONSTRAINT "Reservation_party_range" CHECK ("partySize" BETWEEN 1 AND 50);
ALTER TABLE "Table" ADD CONSTRAINT "Table_position_range" CHECK (("posX" IS NULL OR "posX" BETWEEN 0 AND 100) AND ("posY" IS NULL OR "posY" BETWEEN 0 AND 100)),
                    ADD CONSTRAINT "Table_rotation_range" CHECK ("rotation" BETWEEN 0 AND 359);
