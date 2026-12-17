import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminDb } from "@/server/db/client";
import { Client } from "./client";
import { cleanup, createApprovedCafe, loginAll } from "./fixtures";

type Cafe = Awaited<ReturnType<typeof createApprovedCafe>>;
let A: Cafe, B: Cafe;
let owner: Client, cashier: Client, otherOwner: Client;
let table: { id: string; token: string };

const json = async (p: Promise<Response>) => { const r = await p; return { status: r.status, body: await r.json() }; };
const items = () => adminDb.menuItem.findMany({ where: { cafeId: A.cafe.id, deletedAt: null }, include: { variants: true, category: true } });
const byName = async (name: string) => (await items()).find((i) => i.name === name)!;

const CSV = "Category,Name,Price,Sizes,Diet\nTiffin,Dosa,60,,Veg\nCoffee,Kaapi,25,Small:25|Large:40,Veg";

beforeAll(async () => {
  [A, B] = [await createApprovedCafe("toolA"), await createApprovedCafe("toolB")];
  [owner, cashier, otherOwner] = await loginAll(A.owner.email, A.cashier.email, B.owner.email);
  await owner.post("/api/v1/tables/bulk", { count: 2, capacity: 4 });
  table = await adminDb.table.findFirstOrThrow({ where: { cafeId: A.cafe.id }, orderBy: { number: "asc" }, select: { id: true, token: true } });
});
afterAll(() => cleanup([A?.cafe.id, B?.cafe.id].filter(Boolean)));

describe("menu import and export", () => {
  it("previews without changing anything, then imports", async () => {
    const preview = await json(owner.post("/api/v1/menu/import", { csv: CSV }));
    expect(preview.body).toMatchObject({ create: 2, update: 0, errors: 0 });
    expect(await items()).toHaveLength(0);

    const done = await json(owner.post("/api/v1/menu/import", { csv: CSV, apply: true }));
    expect(done.body).toEqual({ created: 2, updated: 0 });
    expect((await byName("Kaapi")).variants).toHaveLength(2);
  });

  it("updates matching dishes and records the price change", async () => {
    const done = await json(owner.post("/api/v1/menu/import", { csv: CSV.replace("Dosa,60", "Dosa,70"), apply: true }));
    expect(done.body).toEqual({ created: 0, updated: 2 });
    const dosa = await byName("Dosa");
    expect(dosa.pricePaise).toBe(7000);
    const history = await json(owner.get(`/api/v1/menu/items/${dosa.id}/prices`));
    expect(history.body.history[0]).toMatchObject({ oldPaise: 6000, newPaise: 7000 });
  });

  it("changes nothing if any line is wrong", async () => {
    const res = await owner.post("/api/v1/menu/import", { csv: "Category,Name,Price\nTiffin,Idli,40\nTiffin,Vada,free", apply: true });
    expect(res.status).toBe(400);
    expect(await items()).toHaveLength(2);
  });

  it("exports a file that imports as pure updates", async () => {
    const res = await owner.get("/api/v1/menu/export");
    expect(res.headers.get("content-type")).toContain("text/csv");
    const again = await json(owner.post("/api/v1/menu/import", { csv: await res.text() }));
    expect(again.body).toMatchObject({ create: 0, update: 2, errors: 0 });
  });

  it("is for people who manage the menu, in their own café only", async () => {
    expect((await cashier.get("/api/v1/menu/export")).status).toBe(403);
    expect((await cashier.post("/api/v1/menu/import", { csv: CSV, apply: true })).status).toBe(403);
    expect((await new Client().get("/api/v1/menu/export")).status).toBe(401);
    const dosa = await byName("Dosa");
    expect((await otherOwner.post(`/api/v1/menu/items/${dosa.id}/duplicate`)).status).toBe(404);
    expect((await otherOwner.post(`/api/v1/menu/categories/${dosa.categoryId}/duplicate`)).status).toBe(404);
    expect((await json(otherOwner.get(`/api/v1/menu/items/${dosa.id}/prices`))).body.history).toEqual([]);
    expect(await (await otherOwner.get("/api/v1/menu/export")).text()).not.toContain("Dosa");
  });
});

describe("duplicating, bulk prices and schedules", () => {
  it("copies an item with its sizes, and a category as hidden", async () => {
    const kaapi = await byName("Kaapi");
    expect((await owner.post(`/api/v1/menu/items/${kaapi.id}/duplicate`)).status).toBe(201);
    expect((await byName("Kaapi (copy)")).variants).toHaveLength(2);

    const copy = await json(owner.post(`/api/v1/menu/categories/${kaapi.categoryId}/duplicate`));
    expect(copy.status).toBe(201);
    const category = await adminDb.menuCategory.findUniqueOrThrow({ where: { id: copy.body.id }, include: { items: true } });
    expect(category).toMatchObject({ name: "Coffee (copy)", isActive: false });
    expect(category.items).toHaveLength(2);
  });

  it("previews a price rise before applying it to one category", async () => {
    const dosa = await byName("Dosa");
    const body = { categoryIds: [dosa.categoryId], type: "PERCENT", value: 10, roundTo: 100 };
    const preview = await json(owner.post("/api/v1/menu/prices", body));
    expect(preview.body.changes).toEqual([{ id: dosa.id, name: "Dosa", oldPaise: 7000, newPaise: 7700 }]);
    expect((await byName("Dosa")).pricePaise).toBe(7000);
    await owner.post("/api/v1/menu/prices", { ...body, apply: true });
    expect((await byName("Dosa")).pricePaise).toBe(7700);
    expect((await cashier.post("/api/v1/menu/prices", { ...body, apply: true })).status).toBe(403);
  });

  it("hides a category outside its schedule and brings it back when cleared", async () => {
    const dosa = await byName("Dosa");
    const today = new Date(Date.now() + 5.5 * 3600_000).getUTCDay();
    const set = await owner.req(`/api/v1/menu/categories/${dosa.categoryId}`, { method: "PATCH", json: { schedule: { from: "00:00", to: "23:59", days: [(today + 3) % 7] } } });
    expect(set.status).toBe(200);
    const menuNames = async () => JSON.stringify((await json(new Client().get(`/api/public/tables/${table.token}`))).body.menu);
    expect(await menuNames()).not.toContain("Dosa");
    expect((await new Client().post(`/api/public/tables/${table.token}/orders`, { items: [{ itemId: dosa.id, quantity: 1 }] })).status).toBe(409);
    await owner.req(`/api/v1/menu/categories/${dosa.categoryId}`, { method: "PATCH", json: { schedule: null } });
    expect(await menuNames()).toContain("Dosa");
  });
});

describe("guest extras", () => {
  it("refuses table orders outside opening hours when asked to", async () => {
    const dosa = await byName("Dosa");
    const week = (closed: boolean) => Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, { closed, open: "00:00", close: "23:59" }]));
    const before = await adminDb.cafe.findUniqueOrThrow({ where: { id: A.cafe.id } });
    await adminDb.cafe.update({ where: { id: A.cafe.id }, data: { openingHours: week(true), settings: { hoursOnly: true } } });
    const scan = await json(new Client().get(`/api/public/tables/${table.token}`));
    expect(scan.body.ordering.enabled).toBe(false);
    const order = await json(new Client().post(`/api/public/tables/${table.token}/orders`, { items: [{ itemId: dosa.id, quantity: 1 }] }));
    expect(order.status).toBe(409);
    expect(order.body.error.message).toMatch(/closed/i);
    await adminDb.cafe.update({ where: { id: A.cafe.id }, data: { openingHours: before.openingHours as object, settings: {} } });
  });

  it("tells a guest's phone when their visit has been settled", async () => {
    const dosa = await byName("Dosa");
    const guest = new Client();
    expect((await guest.post(`/api/public/tables/${table.token}/orders`, { items: [{ itemId: dosa.id, quantity: 1 }] })).status).toBe(201);
    const visit = await adminDb.tableSession.findFirstOrThrow({ where: { tableId: table.id, status: "OPEN" } });
    const status = () => json(guest.get(`/api/public/tables/${table.token}/visit/${visit.id}`));
    expect((await status()).body.state).toBe("open");

    const bill = await json(cashier.put(`/api/v1/billing/sessions/${visit.id}`, {}));
    await cashier.post(`/api/v1/billing/bills/${bill.body.id}/payments`, { mode: "CASH", amountPaise: bill.body.totalPaise });
    const settled = (await status()).body;
    expect(settled).toMatchObject({ state: "settled", rated: false, canRate: true });
    expect((await guest.get(settled.receipt)).status).toBe(200);
  });

  it("offers an installable app for the café and for a table", async () => {
    const site = await json(new Client().get("/manifest.webmanifest"));
    expect(site.body.icons.length).toBeGreaterThan(1);
    const mine = await json(new Client().get(`/t/${table.token}/manifest.webmanifest`));
    expect(mine.body.start_url).toBe(`/t/${table.token}`);
    expect((await new Client().get("/sw.js")).headers.get("cache-control")).toMatch(/no-cache|max-age=0/);
  });
});

describe("nightly summary", () => {
  it("needs the cron secret and sends each café one summary a day", async () => {
    const run = (secret?: string) => new Client().post("/api/cron/daily-summary", {}, secret ? { authorization: `Bearer ${secret}` } : {});
    expect((await run()).status).toBe(401);
    expect((await run("wrong")).status).toBe(401);
    expect((await run("test-cron-secret")).status).toBe(200);
    const sent = () => adminDb.notification.count({ where: { cafeId: A.cafe.id, template: "daily.summary", channel: "EMAIL" } });
    expect(await sent()).toBe(1);
    expect((await run("test-cron-secret")).status).toBe(200);
    expect(await sent()).toBe(1);
  });
});
