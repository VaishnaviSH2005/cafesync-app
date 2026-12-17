import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminDb } from "@/server/db/client";
import { Client } from "./client";
import { cleanup, createApprovedCafe, loginAll } from "./fixtures";

type Cafe = Awaited<ReturnType<typeof createApprovedCafe>>;
let A: Cafe;
let owner: Client, cashier: Client, kitchen: Client;
let tableToken: string, tableId: string, dish: string;

const guest = () => new Client();
const html = async (c: Client, path: string) => { const r = await c.get(path); return { status: r.status, loc: r.headers.get("location"), body: await r.text() }; };
const order = (extra: Record<string, unknown> = {}) => guest().post(`/api/public/tables/${tableToken}/orders`, { items: [{ itemId: dish, quantity: 2 }], ...extra });

beforeAll(async () => {
  A = await createApprovedCafe("opg");
  [owner, cashier, kitchen] = await loginAll(A.owner.email, A.cashier.email, A.kitchen.email);
  await owner.post("/api/v1/tables/bulk", { count: 2, capacity: 4 });
  const t = await adminDb.table.findFirstOrThrow({ where: { cafeId: A.cafe.id, number: 1 } });
  tableToken = t.token; tableId = t.id;
  const cat = await (await owner.post("/api/v1/menu/categories", { name: "Mains" })).json();
  dish = (await (await owner.post("/api/v1/menu/items", { categoryId: cat.id, name: "Zesty Kori Rotti", pricePaise: 12000, station: "grill" })).json()).id;
}, 60_000);
afterAll(async () => { await cleanup([A.cafe.id]); });

describe("guest page /t/<token>", () => {
  it("offers Add buttons and the ordering section", async () => {
    const r = await html(guest(), `/t/${tableToken}`);
    expect(r.status).toBe(200);
    expect(r.body).toContain("Order from the menu");
    expect(r.body).toContain('aria-label="Add Zesty Kori Rotti"');
    expect(r.body).toContain(A.cafe.name);
  });
  it("shows a notice and no Add buttons while ordering is paused", async () => {
    expect((await owner.req("/api/v1/cafe", { method: "PATCH", json: { orderingEnabled: false } })).status).toBe(200);
    const r = await html(guest(), `/t/${tableToken}`);
    expect(r.body).toContain("isn&#x27;t taking orders");
    expect(r.body).not.toContain('aria-label="Add Zesty Kori Rotti"');
    await owner.req("/api/v1/cafe", { method: "PATCH", json: { orderingEnabled: true } });
  });
});

describe("staff screens", () => {
  it("the orders screen shows live orders with the right buttons", async () => {
    const placed = await (await order({ note: "Extra crispy" })).json();
    expect(placed.order.status).toBe("NEW");
    const r = await html(cashier, "/dashboard/orders");
    expect(r.status).toBe(200);
    expect(r.body).toContain("Zesty Kori Rotti");
    expect(r.body).toContain("Extra crispy");
    expect(r.body).toContain("New order"); // cashier can take orders
  });
  it("the kitchen sees the board but cannot take orders from the orders screen", async () => {
    const k = await html(kitchen, "/dashboard/kds");
    expect(k.status).toBe(200);
    expect(k.body).toContain("Zesty Kori Rotti");
    expect(k.body).toContain("grill"); // station filter
    const o = await html(kitchen, "/dashboard/orders");
    expect(o.status).toBe(200);
    expect(o.body).not.toContain("New order");
  });
  it("the kitchen board doesn't show orders still waiting for confirmation", async () => {
    await owner.req("/api/v1/cafe", { method: "PATCH", json: { autoAcceptOrders: false } });
    const p = await (await order({ guestName: "Hold Me", note: "UNCONFIRMED-MARKER" })).json();
    await owner.req("/api/v1/cafe", { method: "PATCH", json: { autoAcceptOrders: true } });
    expect(p.order.status).toBe("PENDING_CONFIRMATION");
    expect((await html(kitchen, "/dashboard/kds")).body).not.toContain("UNCONFIRMED-MARKER");
    expect((await html(cashier, "/dashboard/orders")).body).toContain("UNCONFIRMED-MARKER");
    await cashier.req(`/api/v1/orders/${p.order.id}`, { method: "PATCH", json: { action: "accept" } });
    expect((await html(kitchen, "/dashboard/kds")).body).toContain("UNCONFIRMED-MARKER");
  });
  it("shows table requests on the orders screen", async () => {
    await guest().post(`/api/public/tables/${tableToken}/service`, { type: "REQUEST_BILL" });
    expect((await html(cashier, "/dashboard/orders")).body).toContain("wants the bill");
  });
  it("the overview and sidebar reflect live orders", async () => {
    const r = await html(owner, "/dashboard");
    expect(r.body).toContain("in progress");
    expect(r.body).toContain('href="/dashboard/orders"');
    expect(r.body).toContain('href="/dashboard/kds"');
  });
  it("signed-out visitors are redirected to log in", async () => {
    for (const path of ["/dashboard/orders", "/dashboard/kds"]) {
      const r = await html(guest(), path);
      expect(r.status).toBeGreaterThanOrEqual(300);
      expect(r.loc).toContain("/login");
    }
  });
  it("the profile page exposes the auto-accept switch and the API stores it", async () => {
    expect((await html(owner, "/dashboard/profile")).body).toContain("Send orders to the kitchen automatically");
    const saved = await (await owner.req("/api/v1/cafe", { method: "PATCH", json: { autoAcceptOrders: false } })).json();
    expect(saved.autoAcceptOrders).toBe(false);
    await owner.req("/api/v1/cafe", { method: "PATCH", json: { autoAcceptOrders: true } });
  });
  it("staff-entered orders reach the kitchen board", async () => {
    const r = await cashier.post("/api/v1/orders", { tableId, items: [{ itemId: dish, quantity: 1, note: "STAFF-NOTE-MARKER" }] });
    expect(r.status).toBe(201);
    expect((await html(kitchen, "/dashboard/kds")).body).toContain("STAFF-NOTE-MARKER");
  });
});
