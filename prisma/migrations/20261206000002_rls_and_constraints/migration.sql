-- ════════════════════════════════════════════════════════════════════════════
-- Layer B of tenant isolation: PostgreSQL Row-Level Security.
--
-- The app connects as `cafeos_app` (NOBYPASSRLS, created by `npm run db:setup`) and sets
-- `app.cafe_id` for each transaction. Policies below make every tenant table invisible and
-- unwritable outside that cafe, even if application code forgets a WHERE clause.
-- FORCE ROW LEVEL SECURITY makes policies apply to the table owner too; only the
-- BYPASSRLS role `cafeos_admin` (platform code) is exempt.
-- ════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION app_current_cafe() RETURNS uuid
LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.cafe_id', true), '')::uuid $$;

-- ── Enable + force RLS and install the isolation policy on every tenant table ──
DO $$
DECLARE
  t text;
  col text;
  tenant_tables text[] := ARRAY[
    'CafeDocument','Subscription','Invoice','Zone','Table','TableSession','ServiceRequest',
    'MenuCategory','MenuItem','ItemVariant','ModifierGroup','Modifier','MenuItemModifierGroup',
    'PriceHistory','Order','OrderItem','OrderItemModifier','Bill','Payment','Coupon','Customer',
    'Feedback','StaffShift','PrinterConfig','SupportTicket','TicketMessage','Notification',
    'AuditLog','Counter','User','Cafe'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    col := CASE WHEN t = 'Cafe' THEN 'id' ELSE 'cafeId' END;
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF t = 'User' THEN
      -- A cafe can never mint platform admins, even if app code is buggy.
      EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
        USING (%I = app_current_cafe())
        WITH CHECK (%I = app_current_cafe() AND role <> 'SUPER_ADMIN')$p$, t, col, col);
    ELSE
      EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
        USING (%I = app_current_cafe())
        WITH CHECK (%I = app_current_cafe())$p$, t, col, col);
    END IF;
  END LOOP;
END $$;

-- ── Privileges for the restricted application role ──
GRANT USAGE ON SCHEMA public TO cafeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cafeos_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cafeos_app;
GRANT EXECUTE ON FUNCTION app_current_cafe() TO cafeos_app;

-- Platform-only tables: invisible to cafes.
REVOKE ALL ON "OtpCode", "RegistrationDraft", "PlatformSetting", "_prisma_migrations" FROM cafeos_app;
-- Platform-managed, read-only for cafes.
REVOKE INSERT, UPDATE, DELETE ON "Plan", "Announcement", "Subscription", "Invoice" FROM cafeos_app;
-- The audit trail is append-only for everyone but the platform.
REVOKE UPDATE, DELETE ON "AuditLog" FROM cafeos_app;

-- A cafe may edit its profile but never its approval state, slug, domain or feature flags,
-- and may not create or delete cafes.
REVOKE INSERT, DELETE, UPDATE ON "Cafe" FROM cafeos_app;
GRANT UPDATE (
  "name","tagline","logoUrl","coverUrl","cuisines","city","pincode","locality","landmark",
  "addressLine","latitude","longitude","phones","email","social","openingHours","fssai","gstin",
  "pan","services","gstInclusive","serviceChargeBps","printerType","timezone","accentColor",
  "theme","settings","updatedAt"
) ON "Cafe" TO cafeos_app;

-- Anything created later by the owner role is usable by the app role too.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cafeos_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO cafeos_app;

-- ── Uniqueness that must ignore soft-deleted rows ──
CREATE UNIQUE INDEX "Table_cafeId_number_live_key" ON "Table" ("cafeId", "number") WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX "Zone_cafeId_name_live_key" ON "Zone" ("cafeId", lower("name")) WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX "Coupon_cafeId_code_live_key" ON "Coupon" ("cafeId", upper("code")) WHERE "deletedAt" IS NULL;
-- A table has at most one open (non-closed) session at a time.
CREATE UNIQUE INDEX "TableSession_one_open_per_table" ON "TableSession" ("tableId") WHERE "status" <> 'CLOSED';

-- ── Data-integrity checks (defence against bad writes from any code path) ──
ALTER TABLE "MenuItem"     ADD CONSTRAINT "MenuItem_price_nonneg"   CHECK ("pricePaise" >= 0),
                           ADD CONSTRAINT "MenuItem_tax_range"      CHECK ("taxBps" BETWEEN 0 AND 10000);
ALTER TABLE "ItemVariant"  ADD CONSTRAINT "ItemVariant_price_nonneg" CHECK ("pricePaise" >= 0);
ALTER TABLE "Modifier"     ADD CONSTRAINT "Modifier_price_nonneg"   CHECK ("pricePaise" >= 0);
ALTER TABLE "ModifierGroup" ADD CONSTRAINT "ModifierGroup_select_range" CHECK ("minSelect" >= 0 AND "maxSelect" >= "minSelect");
ALTER TABLE "OrderItem"    ADD CONSTRAINT "OrderItem_qty_positive"  CHECK ("quantity" > 0),
                           ADD CONSTRAINT "OrderItem_amounts_nonneg" CHECK ("unitPricePaise" >= 0 AND "modifiersPaise" >= 0 AND "lineTotalPaise" >= 0);
ALTER TABLE "Payment"      ADD CONSTRAINT "Payment_amount_positive" CHECK ("amountPaise" > 0);
ALTER TABLE "Bill"         ADD CONSTRAINT "Bill_amounts_nonneg"     CHECK ("subtotalPaise" >= 0 AND "discountPaise" >= 0 AND "totalPaise" >= 0 AND "paidPaise" >= 0);
ALTER TABLE "Feedback"     ADD CONSTRAINT "Feedback_rating_range"   CHECK ("rating" BETWEEN 1 AND 5);
ALTER TABLE "Table"        ADD CONSTRAINT "Table_capacity_positive" CHECK ("capacity" > 0 AND "number" > 0);
ALTER TABLE "Cafe"         ADD CONSTRAINT "Cafe_service_charge_range" CHECK ("serviceChargeBps" BETWEEN 0 AND 3000);

-- ── Cross-tenant reference guard ──
-- Foreign-key checks bypass RLS, so without this a cafe could create a row pointing at another
-- cafe's row (e.g. an Order on someone else's TableSession). This trigger looks the parent up
-- AS THE CALLING ROLE: under RLS another cafe's rows are invisible, so the reference is rejected.
-- (The BYPASSRLS platform role is trusted and unaffected.)
-- Usage: EXECUTE FUNCTION assert_same_tenant('ParentTable','fkColumn', 'ParentTable2','fkColumn2', ...)
CREATE OR REPLACE FUNCTION assert_same_tenant() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  i int := 0;
  parent text;
  fk text;
  val uuid;
  found boolean;
BEGIN
  WHILE i < TG_NARGS LOOP
    parent := TG_ARGV[i];
    fk := TG_ARGV[i + 1];
    val := (to_jsonb(NEW) ->> fk)::uuid;
    IF val IS NOT NULL THEN
      EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE id = $1)', parent) INTO found USING val;
      IF NOT found THEN
        RAISE EXCEPTION 'cross-tenant or dangling reference rejected: %.% -> %', TG_TABLE_NAME, fk, parent
          USING ERRCODE = '42501';
      END IF;
    END IF;
    i := i + 2;
  END LOOP;
  RETURN NEW;
END $$;

DO $$
DECLARE
  -- [table, parentTable1, fk1, parentTable2, fk2, ...]
  specs jsonb := '[
    ["Table",                 "Zone","zoneId"],
    ["TableSession",          "Table","tableId","Customer","customerId"],
    ["ServiceRequest",        "Table","tableId","TableSession","sessionId"],
    ["MenuItem",              "MenuCategory","categoryId"],
    ["ItemVariant",           "MenuItem","itemId"],
    ["Modifier",              "ModifierGroup","groupId"],
    ["MenuItemModifierGroup", "MenuItem","itemId","ModifierGroup","groupId"],
    ["PriceHistory",          "MenuItem","itemId"],
    ["Order",                 "TableSession","sessionId","Customer","customerId"],
    ["OrderItem",             "Order","orderId","MenuItem","menuItemId","ItemVariant","variantId"],
    ["OrderItemModifier",     "OrderItem","orderItemId"],
    ["Bill",                  "TableSession","sessionId","Coupon","couponId"],
    ["Payment",               "Bill","billId"],
    ["Feedback",              "TableSession","sessionId","Order","orderId","Customer","customerId"],
    ["StaffShift",            "User","userId"],
    ["TicketMessage",         "SupportTicket","ticketId"]
  ]'::jsonb;
  spec jsonb;
  args text;
BEGIN
  FOR spec IN SELECT * FROM jsonb_array_elements(specs) LOOP
    SELECT string_agg(quote_literal(v), ',' ORDER BY ord)
      INTO args
      FROM jsonb_array_elements_text(spec) WITH ORDINALITY AS e(v, ord)
      WHERE ord > 1;
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION assert_same_tenant(%s)',
      (spec ->> 0) || '_same_tenant_refs', spec ->> 0, args
    );
  END LOOP;
END $$;
