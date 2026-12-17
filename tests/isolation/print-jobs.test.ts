import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminDb, db, disconnectAll } from "@/server/db/client";
import { runWithTenant } from "@/server/db/context";
import { createTenant, destroyTenant, type TenantFixture } from "../helpers/fixtures";

/** Print jobs hold receipt text (names, phone numbers), so they need the same walls as bills. */
let A: TenantFixture, B: TenantFixture;
let printerB: string, jobA: string, jobB: string;
const asA = <T>(fn: () => Promise<T>) => runWithTenant({ cafeId: A.cafeId, actorType: "user" }, fn);

const mk = async (f: TenantFixture) => {
  const printer = await adminDb.printerConfig.create({ data: { cafeId: f.cafeId, name: "Counter" } });
  const job = await adminDb.printJob.create({ data: { cafeId: f.cafeId, printerId: printer.id, kind: "TEST", data: `secret ${f.cafeId}` } });
  return { printer: printer.id, job: job.id };
};

beforeAll(async () => {
  A = await createTenant("pja");
  B = await createTenant("pjb");
  jobA = (await mk(A)).job;
  ({ printer: printerB, job: jobB } = await mk(B));
});
afterAll(async () => {
  await destroyTenant(A.cafeId);
  await destroyTenant(B.cafeId);
  await disconnectAll();
});

describe("print job isolation", () => {
  it("the tenant client sees and changes only its own jobs", async () => {
    expect((await asA(() => db.printJob.findMany())).map((j) => j.id)).toEqual([jobA]);
    expect(await asA(() => db.printJob.findUnique({ where: { id: jobB } }))).toBeNull();
    expect((await asA(() => db.printJob.updateMany({ where: { id: jobB }, data: { status: "FAILED" } }))).count).toBe(0);
  });
  it("cannot queue a job on another café's printer", async () => {
    await expect(asA(() => db.printJob.create({ data: { printerId: printerB, kind: "TEST", data: "x" } }))).rejects.toThrow();
  });
  it("Row-Level Security holds even for raw SQL", async () => {
    const pg = new Client({ connectionString: process.env.DATABASE_URL });
    await pg.connect();
    try {
      await pg.query("SELECT set_config('app.cafe_id', $1, false)", [A.cafeId]);
      expect((await pg.query('SELECT "id" FROM "PrintJob"')).rows.map((r) => r.id)).toEqual([jobA]);
      expect((await pg.query('DELETE FROM "PrintJob" WHERE "id" = $1', [jobB])).rowCount).toBe(0);
    } finally {
      await pg.end();
    }
  });
});
