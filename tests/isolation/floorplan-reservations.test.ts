import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminDb, db, disconnectAll } from "@/server/db/client";
import { runWithTenant } from "@/server/db/context";
import { createTenant, destroyTenant, type TenantFixture } from "../helpers/fixtures";

/** Isolation for the floor plan, gallery and reservation tables (Phase 3). */
let A: TenantFixture, B: TenantFixture;
let resA: string, resB: string, photoA: string, photoB: string;
const asA = <T>(fn: () => Promise<T>) => runWithTenant({ cafeId: A.cafeId, actorType: "user" }, fn);

const startsAt = new Date(Date.now() + 3 * 86_400_000);
const mkRes = (f: TenantFixture, hash: string) =>
  adminDb.reservation.create({
    data: { cafeId: f.cafeId, tableId: f.tableId, guestName: "Guest", guestPhone: "+919845012345", partySize: 2, startsAt, endsAt: new Date(startsAt.getTime() + 90 * 60_000), tokenHash: hash },
  });

beforeAll(async () => {
  A = await createTenant("fpa");
  B = await createTenant("fpb");
  resA = (await mkRes(A, `h-${A.cafeId}`)).id;
  resB = (await mkRes(B, `h-${B.cafeId}`)).id;
  photoA = (await adminDb.cafePhoto.create({ data: { cafeId: A.cafeId, storageKey: "public/a.png" } })).id;
  photoB = (await adminDb.cafePhoto.create({ data: { cafeId: B.cafeId, storageKey: "public/b.png" } })).id;
});
afterAll(async () => {
  await destroyTenant(A.cafeId);
  await destroyTenant(B.cafeId);
  await disconnectAll();
});

describe("Layer A — tenant extension covers reservations and gallery photos", () => {
  it("lists only the caller's own", async () => {
    expect((await asA(() => db.reservation.findMany())).map((r) => r.id)).toEqual([resA]);
    expect((await asA(() => db.cafePhoto.findMany())).map((p) => p.id)).toEqual([photoA]);
  });
  it("cannot read another café's reservation or photo by id", async () => {
    expect(await asA(() => db.reservation.findUnique({ where: { id: resB } }))).toBeNull();
    expect(await asA(() => db.cafePhoto.findUnique({ where: { id: photoB } }))).toBeNull();
  });
  it("cannot update or delete them (and they are unchanged)", async () => {
    expect((await asA(() => db.reservation.updateMany({ where: { id: resB }, data: { status: "CANCELLED" } }))).count).toBe(0);
    expect((await asA(() => db.cafePhoto.deleteMany({ where: { id: photoB } }))).count).toBe(0);
    expect((await adminDb.reservation.findUniqueOrThrow({ where: { id: resB } })).status).toBe("PENDING");
    expect(await adminDb.cafePhoto.count({ where: { id: photoB } })).toBe(1);
  });
  it("a client-supplied cafeId is overridden with the caller's own", async () => {
    const p = await asA(() => db.cafePhoto.create({ data: { cafeId: B.cafeId, storageKey: "public/x.png" } }));
    expect(p.cafeId).toBe(A.cafeId);
  });
  it("cannot book another café's table", async () => {
    await expect(asA(() => db.reservation.create({
      data: { tableId: B.tableId, guestName: "X", guestPhone: "+919845012345", partySize: 2, startsAt, endsAt: new Date(startsAt.getTime() + 60_000), tokenHash: `x-${Date.now()}` },
    }))).rejects.toThrow();
  });
  it("the exclusion constraint stops two holds on the same table and time", async () => {
    await expect(mkRes(A, `dup-${A.cafeId}`)).rejects.toThrow(/overlap|exclusion|conflict/i);
  });
});

describe("Layer B — Row-Level Security on the new tables (application bypassed)", () => {
  let pg: Client;
  const setTenant = (id: string) => pg.query("SELECT set_config('app.cafe_id', $1, false)", [id]);
  beforeAll(async () => { pg = new Client({ connectionString: process.env.DATABASE_URL }); await pg.connect(); });
  afterAll(async () => { await pg.end(); });

  it("sees nothing without a tenant set", async () => {
    await pg.query("SELECT set_config('app.cafe_id', '', false)");
    for (const t of ['"Reservation"', '"CafePhoto"']) expect((await pg.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n).toBe(0);
  });
  it("a bare SELECT returns only the tenant's rows", async () => {
    await setTenant(A.cafeId);
    for (const t of ['"Reservation"', '"CafePhoto"']) {
      const r = await pg.query(`SELECT "cafeId" FROM ${t}`);
      expect(r.rows.length).toBeGreaterThan(0);
      expect(r.rows.every((x) => x.cafeId === A.cafeId)).toBe(true);
    }
    expect((await pg.query('SELECT 1 FROM "Reservation" WHERE id = $1', [resB])).rowCount).toBe(0);
  });
  it("UPDATE / DELETE on another café's rows affect nothing", async () => {
    await setTenant(A.cafeId);
    expect((await pg.query(`UPDATE "Reservation" SET status = 'CANCELLED' WHERE id = $1`, [resB])).rowCount).toBe(0);
    expect((await pg.query(`DELETE FROM "CafePhoto" WHERE id = $1`, [photoB])).rowCount).toBe(0);
  });
  it("INSERT with another tenant's cafeId is rejected by the policy", async () => {
    await setTenant(A.cafeId);
    await expect(pg.query(`INSERT INTO "CafePhoto" (id, "cafeId", "storageKey") VALUES (gen_random_uuid(), $1, 'public/z.png')`, [B.cafeId])).rejects.toThrow(/row-level security/i);
  });
  it("INSERT without naming cafeId inherits the session tenant", async () => {
    await setTenant(A.cafeId);
    const r = await pg.query(`INSERT INTO "CafePhoto" (id, "storageKey") VALUES (gen_random_uuid(), 'public/inherit.png') RETURNING "cafeId"`);
    expect(r.rows[0].cafeId).toBe(A.cafeId);
  });
});
