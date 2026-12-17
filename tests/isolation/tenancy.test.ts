import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, disconnectAll, tenantTx } from "@/server/db/client";
import { runWithTenant, TenantContextError } from "@/server/db/context";
import { createTenant, destroyTenant, type TenantFixture } from "../helpers/fixtures";

let A: TenantFixture;
let B: TenantFixture;

const asA = <T>(fn: () => Promise<T>) => runWithTenant({ cafeId: A.cafeId, actorType: "user" }, fn);

beforeAll(async () => {
  A = await createTenant("a");
  B = await createTenant("b");
});

afterAll(async () => {
  await destroyTenant(A.cafeId);
  await destroyTenant(B.cafeId);
  await disconnectAll();
});

// ───────────────────────────────────────────────────────────────────────────
describe("Layer A — Prisma tenant extension (IDOR attempts as cafe A against cafe B)", () => {
  it("refuses to run without a tenant context", async () => {
    await expect(db.order.findMany()).rejects.toBeInstanceOf(TenantContextError);
  });

  it("lists only the caller's own rows", async () => {
    const orders = await asA(() => db.order.findMany());
    expect(orders.map((o) => o.id)).toEqual([A.orderId]);
    const items = await asA(() => db.menuItem.findMany());
    expect(items.every((i) => i.cafeId === A.cafeId)).toBe(true);
  });

  const reads: Array<[string, (f: TenantFixture) => Promise<unknown>]> = [
    ["order", (f: TenantFixture) => db.order.findUnique({ where: { id: f.orderId } })],
    ["menu item", (f: TenantFixture) => db.menuItem.findUnique({ where: { id: f.itemId } })],
    ["table", (f: TenantFixture) => db.table.findUnique({ where: { id: f.tableId } })],
    ["bill", (f: TenantFixture) => db.bill.findUnique({ where: { id: f.billId } })],
    ["table session", (f: TenantFixture) => db.tableSession.findUnique({ where: { id: f.sessionId } })],
    ["customer", (f: TenantFixture) => db.customer.findUnique({ where: { id: f.customerId } })],
    ["user", (f: TenantFixture) => db.user.findUnique({ where: { id: f.userId } })],
  ];
  it.each(reads)("cannot read B's %s by id", async (_name, read) => {
    expect(await asA(() => read(B))).toBeNull();
  });

  it("cannot read B's data by passing cafeId in the filter (it is overridden with the caller's own)", async () => {
    const rows = await asA(() => db.order.findMany({ where: { cafeId: B.cafeId } }));
    expect(rows.map((r) => r.id)).not.toContain(B.orderId);
    expect(rows.every((r) => r.cafeId === A.cafeId)).toBe(true);
  });

  it("cannot reach B's rows through an OR / relation filter", async () => {
    const viaOr = await asA(() => db.order.findMany({ where: { OR: [{ id: B.orderId }, { cafeId: B.cafeId }] } }));
    expect(viaOr).toEqual([]);
    const viaRelation = await asA(() => db.orderItem.findMany({ where: { order: { cafeId: B.cafeId } } }));
    expect(viaRelation).toEqual([]);
  });

  it("cannot update B's rows (and B's data is unchanged)", async () => {
    await expect(asA(() => db.order.update({ where: { id: B.orderId }, data: { note: "pwned" } }))).rejects.toThrow();
    const res = await asA(() => db.menuItem.updateMany({ where: { id: B.itemId }, data: { pricePaise: 1 } }));
    expect(res.count).toBe(0);
    const { adminDb } = await import("@/server/db/client");
    expect((await adminDb.order.findUnique({ where: { id: B.orderId } }))?.note).toBeNull();
    expect((await adminDb.menuItem.findUnique({ where: { id: B.itemId } }))?.pricePaise).toBe(8000);
  });

  it("cannot delete B's rows", async () => {
    await expect(asA(() => db.table.delete({ where: { id: B.tableId } }))).rejects.toThrow();
    expect((await asA(() => db.table.deleteMany({ where: { id: B.tableId } }))).count).toBe(0);
    const { adminDb } = await import("@/server/db/client");
    expect(await adminDb.table.findUnique({ where: { id: B.tableId } })).not.toBeNull();
  });

  it("cannot create rows for B, or move its own rows to B", async () => {
    const z = await asA(() => db.zone.create({ data: { name: "Terrace", cafeId: B.cafeId } }));
    expect(z.cafeId).toBe(A.cafeId); // client-supplied cafeId is overridden

    await asA(() => db.zone.update({ where: { id: A.zoneId }, data: { cafeId: B.cafeId, name: "Renamed" } }));
    const { adminDb } = await import("@/server/db/client");
    expect((await adminDb.zone.findUnique({ where: { id: A.zoneId } }))?.cafeId).toBe(A.cafeId);
  });

  it("cannot attach A's data to B's parents (cross-tenant foreign keys)", async () => {
    // An order for B's table session…
    await expect(
      asA(() => db.order.create({ data: { sessionId: B.sessionId, orderNo: 99, subtotalPaise: 1 } })),
    ).rejects.toThrow(/cross-tenant|reference/i);
    // …or an item pointing at B's category.
    await expect(
      asA(() => db.menuItem.create({ data: { categoryId: B.categoryId, name: "x", pricePaise: 1 } })),
    ).rejects.toThrow(/cross-tenant|reference/i);
  });

  it("nested includes never leak another tenant's rows", async () => {
    const orders = await asA(() => db.order.findMany({ include: { items: true, session: { include: { table: true } } } }));
    expect(JSON.stringify(orders)).not.toContain(B.cafeId);
  });

  it("denies platform-only tables and cafe creation/approval from the tenant client", async () => {
    await expect(asA(() => db.otpCode.findMany())).rejects.toThrow(/not accessible|permission denied/i);
    await expect(asA(() => db.plan.update({ where: { code: "BASIC" }, data: { pricePaise: 0 } }))).rejects.toThrow(/read-only/i);
    await expect(asA(() => db.cafe.create({ data: { slug: "evil", name: "evil" } }))).rejects.toThrow();
  });

  it("tenantTx is atomic and scoped", async () => {
    await expect(
      asA(() =>
        tenantTx(async (tx) => {
          await tx.zone.create({ data: { name: "Rolled back" } });
          await tx.order.update({ where: { id: B.orderId }, data: { note: "x" } }); // foreign row → throws
        }),
      ),
    ).rejects.toThrow();
    const zones = await asA(() => db.zone.findMany({ where: { name: "Rolled back" } }));
    expect(zones).toEqual([]);
  });
});

// ───────────────────────────────────────────────────────────────────────────
describe("Layer B — PostgreSQL Row-Level Security (application bypassed entirely)", () => {
  let pg: Client;

  /** Raw connection as the restricted app role, with NO application-layer scoping. */
  const connect = async () => {
    const c = new Client({ connectionString: process.env.DATABASE_URL });
    await c.connect();
    return c;
  };
  const setTenant = (c: Client, id: string) => c.query("SELECT set_config('app.cafe_id', $1, false)", [id]);

  beforeAll(async () => {
    pg = await connect();
  });
  afterAll(async () => {
    await pg.end();
  });

  it("the app role is subject to RLS (not superuser, no BYPASSRLS)", async () => {
    const r = await pg.query("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user");
    expect(r.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it("sees nothing without a tenant set", async () => {
    await pg.query("SELECT set_config('app.cafe_id', '', false)");
    for (const t of ['"Order"', '"MenuItem"', '"Table"', '"Bill"', '"User"', '"Cafe"']) {
      expect((await pg.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n).toBe(0);
    }
  });

  it("with A's tenant set, a bare SELECT * returns only A's rows", async () => {
    await setTenant(pg, A.cafeId);
    const r = await pg.query('SELECT "cafeId" FROM "Order"');
    expect(r.rows.length).toBeGreaterThan(0);
    expect(r.rows.every((x) => x.cafeId === A.cafeId)).toBe(true);
    // Even a direct id lookup of B's row returns nothing.
    expect((await pg.query('SELECT 1 FROM "Order" WHERE id = $1', [B.orderId])).rowCount).toBe(0);
  });

  it("UPDATE / DELETE on B's rows affect zero rows", async () => {
    await setTenant(pg, A.cafeId);
    expect((await pg.query(`UPDATE "Order" SET note = 'pwned' WHERE id = $1`, [B.orderId])).rowCount).toBe(0);
    expect((await pg.query(`DELETE FROM "MenuItem" WHERE id = $1`, [B.itemId])).rowCount).toBe(0);
    // A blanket DELETE only ever reaches A's own rows (proves scoping, not blanket denial). Rolled back.
    await pg.query("BEGIN");
    const del = await pg.query(`DELETE FROM "MenuItem" RETURNING "cafeId"`);
    await pg.query("ROLLBACK");
    expect(del.rowCount).toBeGreaterThan(0);
    expect(del.rows.every((r) => r.cafeId === A.cafeId)).toBe(true);
  });

  it("INSERT with another tenant's cafeId is rejected by the policy", async () => {
    await setTenant(pg, A.cafeId);
    await expect(
      pg.query(`INSERT INTO "Zone" (id, "cafeId", name, "updatedAt") VALUES (gen_random_uuid(), $1, 'x', now())`, [B.cafeId]),
    ).rejects.toThrow(/row-level security/i);
  });

  it("INSERT without naming cafeId inherits the session tenant (DB default)", async () => {
    await setTenant(pg, A.cafeId);
    const r = await pg.query(
      `INSERT INTO "Zone" (id, name, "updatedAt") VALUES (gen_random_uuid(), 'Inherited', now()) RETURNING "cafeId"`,
    );
    expect(r.rows[0].cafeId).toBe(A.cafeId);
  });

  it("a cafe cannot approve itself, change its slug, or create/delete cafes", async () => {
    await setTenant(pg, A.cafeId);
    await expect(pg.query(`UPDATE "Cafe" SET status = 'APPROVED' WHERE id = $1`, [A.cafeId])).rejects.toThrow(/permission denied/i);
    await expect(pg.query(`UPDATE "Cafe" SET slug = 'hijack' WHERE id = $1`, [A.cafeId])).rejects.toThrow(/permission denied/i);
    await expect(pg.query(`DELETE FROM "Cafe" WHERE id = $1`, [A.cafeId])).rejects.toThrow(/permission denied/i);
    // …but it can edit its own profile.
    expect((await pg.query(`UPDATE "Cafe" SET tagline = 'Fresh filter coffee' WHERE id = $1`, [A.cafeId])).rowCount).toBe(1);
  });

  it("a cafe cannot mint a SUPER_ADMIN or tamper with the append-only audit log", async () => {
    await setTenant(pg, A.cafeId);
    await expect(
      pg.query(
        `INSERT INTO "User" (id, "cafeId", email, name, "passwordHash", role, "updatedAt")
         VALUES (gen_random_uuid(), $1, $2, 'x', 'x', 'SUPER_ADMIN', now())`,
        [A.cafeId, `root-${Date.now()}@evil.test`],
      ),
    ).rejects.toThrow(/row-level security/i);

    await pg.query(`INSERT INTO "AuditLog" (id, "cafeId", action) VALUES (gen_random_uuid(), $1, 'test.entry')`, [A.cafeId]);
    await expect(pg.query(`UPDATE "AuditLog" SET action = 'tampered'`)).rejects.toThrow(/permission denied/i);
    await expect(pg.query(`DELETE FROM "AuditLog"`)).rejects.toThrow(/permission denied/i);
  });

  it("platform-only tables are unreadable by the app role", async () => {
    await expect(pg.query(`SELECT * FROM "OtpCode"`)).rejects.toThrow(/permission denied/i);
    await expect(pg.query(`SELECT * FROM "RegistrationDraft"`)).rejects.toThrow(/permission denied/i);
  });

  it("subscriptions and plans cannot be self-edited by a cafe", async () => {
    await setTenant(pg, A.cafeId);
    await expect(pg.query(`UPDATE "Plan" SET "pricePaise" = 0`)).rejects.toThrow(/permission denied/i);
    await expect(pg.query(`INSERT INTO "Subscription" (id,"cafeId","planId","expiresAt","updatedAt") VALUES (gen_random_uuid(),$1,gen_random_uuid(),now(),now())`, [A.cafeId])).rejects.toThrow(/permission denied/i);
  });
});
