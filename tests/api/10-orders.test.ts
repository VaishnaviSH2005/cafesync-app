import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminDb } from "@/server/db/client";
import { BASE, Client } from "./client";
import { cleanup, createApprovedCafe, loginAll } from "./fixtures";

type Cafe = Awaited<ReturnType<typeof createApprovedCafe>>;
let A: Cafe, B: Cafe;
let owner: Client, cashier: Client, kitchen: Client, otherOwner: Client;
let T1: { id: string; token: string }, T2: { id: string; token: string }, T3: { id: string; token: string };
let dosa: string, coffee: string, soldOut: string, limited: string;
let small: string, large: string;
let sugarGroup: string, extrasGroup: string;
let sweet: string, plain: string, cream: string, syrup: string, choc: string;
let bItem: string;

const guest = () => new Client();
const key = () => `k-${Math.random().toString(36).slice(2)}-${Date.now()}`;
const line = (itemId: string, extra: Record<string, unknown> = {}) => ({ itemId, quantity: 1, ...extra });
const order = (token: string, items: unknown[], extra: Record<string, unknown> = {}, c = guest()) => c.post(`/api/public/tables/${token}/orders`, { items, ...extra });
const place = async (token: string, items: unknown[], extra: Record<string, unknown> = {}) => {
  const r = await order(token, items, extra);
  return { status: r.status, body: await r.json() };
};
const setSettings = async (cafeId: string, patch: Record<string, unknown>) => {
  const c = await adminDb.cafe.findUniqueOrThrow({ where: { id: cafeId }, select: { settings: true } });
  await adminDb.cafe.update({ where: { id: cafeId }, data: { settings: { ...((c.settings ?? {}) as object), ...patch } as object } });
};

beforeAll(async () => {
  [A, B] = [await createApprovedCafe("ordA"), await createApprovedCafe("ordB")];
  [owner, cashier, kitchen, otherOwner] = await loginAll(A.owner.email, A.cashier.email, A.kitchen.email, B.owner.email);

  await owner.post("/api/v1/tables/bulk", { count: 3, capacity: 4 });
  const tables = await adminDb.table.findMany({ where: { cafeId: A.cafe.id }, orderBy: { number: "asc" } });
  [T1, T2, T3] = tables.map((t) => ({ id: t.id, token: t.token }));

  const cat = await (await owner.post("/api/v1/menu/categories", { name: "Menu" })).json();
  const mkItem = async (body: object) => (await (await owner.post("/api/v1/menu/items", { categoryId: cat.id, ...body })).json());
  sugarGroup = (await (await owner.post("/api/v1/menu/modifier-groups", { name: "Sugar", minSelect: 1, maxSelect: 1, modifiers: [{ name: "Sweet" }, { name: "Plain" }] })).json()).id;
  extrasGroup = (await (await owner.post("/api/v1/menu/modifier-groups", { name: "Extras", minSelect: 0, maxSelect: 2, modifiers: [{ name: "Cream", pricePaise: 1500 }, { name: "Syrup", pricePaise: 2000 }, { name: "Choc", pricePaise: 2500 }] })).json()).id;

  dosa = (await mkItem({ name: "Masala Dosa", pricePaise: 8000, taxBps: 500 })).id;
  const c = await mkItem({
    name: "Cold Coffee", pricePaise: 4000, diet: "VEG", station: "bar",
    variants: [{ name: "Small", pricePaise: 4000, isDefault: true }, { name: "Large", pricePaise: 6000 }],
    modifierGroupIds: [sugarGroup, extrasGroup],
  });
  coffee = c.id;
  soldOut = (await mkItem({ name: "Vada", pricePaise: 3000, isAvailable: false })).id;
  limited = (await mkItem({ name: "Special Thali", pricePaise: 15000, stockCount: 3 })).id;

  const menu = await (await guest().get(`/api/public/tables/${T1.token}`)).json();
  const cf = menu.menu.flatMap((x: { items: unknown[] }) => x.items).find((i: { id: string }) => i.id === coffee);
  small = cf.variants.find((v: { name: string }) => v.name === "Small").id;
  large = cf.variants.find((v: { name: string }) => v.name === "Large").id;
  const opt = (g: string, n: string) => cf.groups.find((x: { id: string }) => x.id === g).options.find((o: { name: string }) => o.name === n).id;
  sweet = opt(sugarGroup, "Sweet"); plain = opt(sugarGroup, "Plain");
  cream = opt(extrasGroup, "Cream"); syrup = opt(extrasGroup, "Syrup"); choc = opt(extrasGroup, "Choc");

  const catB = await (await otherOwner.post("/api/v1/menu/categories", { name: "B" })).json();
  bItem = (await (await otherOwner.post("/api/v1/menu/items", { categoryId: catB.id, name: "B Dish", pricePaise: 5000 })).json()).id;
}, 120_000);
afterAll(async () => { await cleanup([A.cafe.id, B.cafe.id]); });

describe("the public menu carries what ordering needs", () => {
  it("variants have ids and add-on groups are listed with their rules", async () => {
    const m = await (await guest().get(`/api/public/tables/${T1.token}`)).json();
    expect(m.ordering).toEqual({ enabled: true, autoAccept: true, requirePhone: false, minOrderPaise: 0, needsLocation: false });
    const cf = m.menu.flatMap((x: { items: unknown[] }) => x.items).find((i: { id: string }) => i.id === coffee);
    expect(cf.variants.map((v: { name: string }) => v.name)).toEqual(["Small", "Large"]);
    expect(cf.groups.map((g: { name: string; minSelect: number; maxSelect: number }) => [g.name, g.minSelect, g.maxSelect])).toEqual([["Sugar", 1, 1], ["Extras", 0, 2]]);
    expect(JSON.stringify(m)).not.toContain(A.cafe.id);
  });
});

describe("placing an order from the QR page", () => {
  it("prices everything on the server: (size + add-ons) × qty", async () => {
    const r = await place(T1.token, [line(coffee, { variantId: large, modifierIds: [sweet, cream, syrup], quantity: 2 }), line(dosa)]);
    expect(r.status).toBe(201);
    expect(r.body.order).toMatchObject({ orderNo: 1, status: "NEW", source: "CUSTOMER", subtotalPaise: 27000 }); // (6000+1500+2000)*2 + 8000
    const coffeeLine = r.body.order.items.find((i: { name: string }) => i.name === "Cold Coffee");
    expect(coffeeLine).toMatchObject({ variant: "Large", quantity: 2, lineTotalPaise: 19000, station: "bar" });
    expect(coffeeLine.modifiers.sort()).toEqual(["Cream", "Sweet", "Syrup"]);
  });
  it("ignores any price, cafeId or status the client tries to send", async () => {
    const r = await place(T2.token, [{ ...line(dosa), pricePaise: 1, unitPricePaise: 1, lineTotalPaise: 1, cafeId: B.cafe.id }], { subtotalPaise: 1, status: "SERVED", cafeId: B.cafe.id });
    expect(r.status).toBe(201);
    expect(r.body.order).toMatchObject({ subtotalPaise: 8000, status: "NEW" });
    expect(await adminDb.order.count({ where: { cafeId: B.cafe.id } })).toBe(0);
  });
  it("uses the default size when none is chosen", async () => {
    const r = await place(T2.token, [line(coffee, { modifierIds: [plain] })]);
    expect(r.body.order.subtotalPaise).toBe(4000);
    expect(r.body.order.items[0].variant).toBe("Small");
  });
  it("snapshots names and prices so later menu edits don't change history", async () => {
    const r = await place(T2.token, [line(dosa)]);
    await owner.req(`/api/v1/menu/items/${dosa}`, { method: "PATCH", json: { name: "Renamed", pricePaise: 99999 } });
    const o = await adminDb.orderItem.findFirstOrThrow({ where: { orderId: r.body.order.id } });
    expect(o).toMatchObject({ nameSnapshot: "Masala Dosa", unitPricePaise: 8000, lineTotalPaise: 8000 });
    await owner.req(`/api/v1/menu/items/${dosa}`, { method: "PATCH", json: { name: "Masala Dosa", pricePaise: 8000 } });
  });

  it("enforces add-on rules", async () => {
    const none = await place(T1.token, [line(coffee)]);
    expect(none.status).toBe(400);
    expect(none.body.error.message).toMatch(/Sugar/);
    const tooMany = await place(T1.token, [line(coffee, { modifierIds: [sweet, cream, syrup, choc] })]);
    expect(tooMany.status).toBe(400);
    const twoSugars = await place(T1.token, [line(coffee, { modifierIds: [sweet, plain] })]);
    expect(twoSugars.status).toBe(400);
    const dupe = await place(T1.token, [line(coffee, { modifierIds: [sweet, cream, cream] })]);
    expect(dupe.status).toBe(400);
  });
  it("rejects add-ons that don't belong to the item, and sizes on items without sizes", async () => {
    expect((await place(T1.token, [line(dosa, { modifierIds: [cream] })])).status).toBe(400);
    expect((await place(T1.token, [line(dosa, { variantId: large })])).status).toBe(400);
    expect((await place(T1.token, [line(coffee, { variantId: crypto.randomUUID(), modifierIds: [sweet] })])).status).toBe(400);
  });
  it("refuses sold-out items and unavailable add-ons", async () => {
    const r = await place(T1.token, [line(soldOut)]);
    expect(r.status).toBe(409);
    expect(r.body.error.message).toMatch(/sold out/i);
    await owner.req(`/api/v1/menu/modifier-groups/${extrasGroup}`, { method: "PUT", json: { name: "Extras", minSelect: 0, maxSelect: 2, modifiers: [{ name: "Cream", pricePaise: 1500, isAvailable: false }, { name: "Syrup", pricePaise: 2000 }, { name: "Choc", pricePaise: 2500 }] } });
    // (editing a group may recreate its options; the old option id then simply no longer exists)
    expect([400, 409]).toContain((await place(T1.token, [line(coffee, { modifierIds: [sweet, cream] })])).status);
  });
  it("never accepts another café's menu items", async () => {
    const r = await place(T1.token, [line(bItem)]);
    expect(r.status).toBe(409);
    expect(await adminDb.order.count({ where: { cafeId: B.cafe.id } })).toBe(0);
  });
  it("validates the request itself", async () => {
    expect((await order(T1.token, [])).status).toBe(422);
    expect((await order(T1.token, [line(dosa, { quantity: 0 })])).status).toBe(422);
    expect((await order(T1.token, [line(dosa, { quantity: 21 })])).status).toBe(422);
    expect((await order(T1.token, [{ itemId: "nope", quantity: 1 }])).status).toBe(422);
    expect((await order("not-a-token", [line(dosa)])).status).toBe(404);
  });

  it("numbers orders per café and shares one session per table", async () => {
    const a = await place(T3.token, [line(dosa)]);
    const b = await place(T3.token, [line(dosa)]);
    expect(b.body.order.orderNo).toBe(a.body.order.orderNo + 1);
    expect(await adminDb.tableSession.count({ where: { tableId: T3.id } })).toBe(1);
    const nums = (await adminDb.order.findMany({ where: { cafeId: A.cafe.id }, select: { orderNo: true } })).map((o) => o.orderNo);
    expect(new Set(nums).size).toBe(nums.length);
    // café B has its own counter
    const tB = await adminDb.table.create({ data: { cafeId: B.cafe.id, number: 1, token: `tb-${Date.now()}`, capacity: 2 } });
    const rb = await place(tB.token, [line(bItem)]);
    expect(rb.body.order.orderNo).toBe(1);
  });
  it("retrying with the same idempotency key returns the same order", async () => {
    const k = key();
    const first = await place(T2.token, [line(dosa)], { idempotencyKey: k });
    const again = await place(T2.token, [line(dosa)], { idempotencyKey: k });
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(again.body.replay).toBe(true);
    expect(again.body.order.id).toBe(first.body.order.id);
    expect(await adminDb.order.count({ where: { cafeId: A.cafe.id, idempotencyKey: k } })).toBe(1);
  });
  it("concurrent identical submissions never create two orders", async () => {
    const k = key();
    const rs = await Promise.all([1, 2, 3].map(() => order(T2.token, [line(dosa)], { idempotencyKey: k })));
    expect(rs.every((r) => [200, 201, 409, 500].includes(r.status))).toBe(true);
    expect(await adminDb.order.count({ where: { cafeId: A.cafe.id, idempotencyKey: k } })).toBe(1);
  });

  it("tracks stock: the last portions can't be oversold, and cancelling puts them back", async () => {
    const t = await place(T3.token, [line(limited, { quantity: 2 })]);
    expect(t.status).toBe(201);
    const over = await place(T3.token, [line(limited, { quantity: 2 })]);
    expect(over.status).toBe(409);
    expect(over.body.error.message).toMatch(/Only 1/);
    expect((await adminDb.menuItem.findUniqueOrThrow({ where: { id: limited } })).stockCount).toBe(1);
    expect((await cashier.req(`/api/v1/orders/${t.body.order.id}`, { method: "PATCH", json: { action: "cancel", reason: "Guest left" } })).status).toBe(200);
    expect((await adminDb.menuItem.findUniqueOrThrow({ where: { id: limited } })).stockCount).toBe(3);
  });
  it("two tables fighting for the last portion: exactly one wins", async () => {
    await adminDb.menuItem.update({ where: { id: limited }, data: { stockCount: 1 } });
    const rs = await Promise.all([T1, T2, T3].map((t) => order(t.token, [line(limited)])));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409)).toHaveLength(2);
    expect((await adminDb.menuItem.findUniqueOrThrow({ where: { id: limited } })).stockCount).toBe(0);
    await adminDb.menuItem.update({ where: { id: limited }, data: { stockCount: null } });
  });

  it("respects the café's ordering switch", async () => {
    await setSettings(A.cafe.id, { orderingEnabled: false });
    const r = await place(T1.token, [line(dosa)]);
    expect(r.status).toBe(409);
    expect(r.body.error.message).toMatch(/isn't taking orders/);
    expect((await (await guest().get(`/api/public/tables/${T1.token}`)).json()).ordering.enabled).toBe(false);
    await setSettings(A.cafe.id, { orderingEnabled: true });
  });
  it("holds orders for staff confirmation when auto-accept is off", async () => {
    await setSettings(A.cafe.id, { autoAcceptOrders: false });
    const r = await place(T1.token, [line(dosa)]);
    await setSettings(A.cafe.id, { autoAcceptOrders: true });
    expect(r.body.order.status).toBe("PENDING_CONFIRMATION");
    const kds = await kitchen.req(`/api/v1/orders/${r.body.order.id}`, { method: "PATCH", json: { action: "accept" } });
    expect(kds.status).toBe(403);
    const ok = await cashier.req(`/api/v1/orders/${r.body.order.id}`, { method: "PATCH", json: { action: "accept" } });
    expect((await ok.json()).status).toBe("NEW");
  });
  it("refuses new orders once the bill has been requested", async () => {
    const t = await adminDb.table.create({ data: { cafeId: A.cafe.id, number: 50, token: `bill-${Date.now()}`, capacity: 2 } });
    await adminDb.tableSession.create({ data: { cafeId: A.cafe.id, tableId: t.id, tokenHash: `h-${Date.now()}`, status: "BILLING" } });
    const r = await place(t.token, [line(dosa)]);
    expect(r.status).toBe(409);
    expect(r.body.error.message).toMatch(/bill/i);
  });
  it("stops a table flooding the kitchen", async () => {
    const t = await adminDb.table.create({ data: { cafeId: A.cafe.id, number: 51, token: `flood-${Date.now()}`, capacity: 2 } });
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await order(t.token, [line(dosa)])).status);
    expect(codes.filter((c) => c === 201)).toHaveLength(10);
    expect(codes.filter((c) => c === 429).length).toBeGreaterThanOrEqual(1);
  });
});

describe("what the table sees", () => {
  it("lists this visit's orders and a running total that skips cancelled ones, with no private data", async () => {
    const t = await adminDb.table.create({ data: { cafeId: A.cafe.id, number: 60, token: `view-${Date.now()}`, capacity: 2 } });
    const a = await place(t.token, [line(dosa, { quantity: 2 })]);
    const b = await place(t.token, [line(dosa)]);
    await cashier.req(`/api/v1/orders/${b.body.order.id}`, { method: "PATCH", json: { action: "cancel" } });
    const v = await (await guest().get(`/api/public/tables/${t.token}/orders`)).json();
    expect(v.orders.map((o: { id: string }) => o.id)).toEqual([a.body.order.id, b.body.order.id]);
    expect(v.totalPaise).toBe(16000);
    const raw = JSON.stringify(v);
    for (const secret of [A.cafe.id, t.token, "cafeId", "tokenHash", "idempotencyKey"]) expect(raw).not.toContain(secret);
  });
  it("lets a diner call the waiter or ask for the bill; duplicates collapse; staff can clear them", async () => {
    const t = await adminDb.table.create({ data: { cafeId: A.cafe.id, number: 61, token: `svc-${Date.now()}`, capacity: 2 } });
    const first = await (await guest().post(`/api/public/tables/${t.token}/service`, { type: "CALL_WAITER" })).json();
    const dupe = await (await guest().post(`/api/public/tables/${t.token}/service`, { type: "CALL_WAITER" })).json();
    expect(first.alreadyRequested).toBe(false);
    expect(dupe).toMatchObject({ id: first.id, alreadyRequested: true });
    expect((await guest().post(`/api/public/tables/${t.token}/service`, { type: "DANCE" })).status).toBe(422);
    expect((await (await guest().get(`/api/public/tables/${t.token}/orders`)).json()).requests).toEqual(["CALL_WAITER"]);

    const list = await (await cashier.get("/api/v1/service-requests")).json();
    expect(list.requests.some((r: { id: string; table: { number: number } }) => r.id === first.id && r.table.number === 61)).toBe(true);
    expect((await otherOwner.get("/api/v1/service-requests")).status).toBe(200);
    expect((await (await otherOwner.get("/api/v1/service-requests")).json()).requests.some((r: { id: string }) => r.id === first.id)).toBe(false);
    expect((await otherOwner.req(`/api/v1/service-requests/${first.id}`, { method: "PATCH", json: {} })).status).toBe(404);
    expect((await cashier.req(`/api/v1/service-requests/${first.id}`, { method: "PATCH", json: {} })).status).toBe(200);
    expect((await cashier.req(`/api/v1/service-requests/${first.id}`, { method: "PATCH", json: {} })).status).toBe(404);
  });
});

describe("staff: the order lifecycle and who may do what", () => {
  // Staff-entered, so these never trip the guest flood guard that the earlier tests exercise on table 1.
  const fresh = async () => (await (await cashier.post("/api/v1/orders", { tableId: T1.id, items: [line(dosa)] })).json()).id as string;
  const act = (c: Client, id: string, action: string, reason?: string) => c.req(`/api/v1/orders/${id}`, { method: "PATCH", json: { action, reason } });

  it("NEW → PREPARING → READY → SERVED, and items follow", async () => {
    const id = await fresh();
    expect((await (await act(kitchen, id, "start")).json()).status).toBe("PREPARING");
    const ready = await (await act(kitchen, id, "ready")).json();
    expect(ready.status).toBe("READY");
    expect(ready.items.every((i: { status: string }) => i.status === "READY")).toBe(true);
    expect((await act(kitchen, id, "serve")).status).toBe(403);
    const served = await (await act(cashier, id, "serve")).json();
    expect(served.status).toBe("SERVED");
  });
  it("refuses impossible moves", async () => {
    const id = await fresh();
    expect((await act(cashier, id, "serve")).status).toBe(409);
    await act(cashier, id, "serve").catch(() => undefined);
    await act(kitchen, id, "ready");
    await act(cashier, id, "serve");
    expect((await act(kitchen, id, "start")).status).toBe(409);
    expect((await act(cashier, id, "cancel")).status).toBe(409);
  });
  it("only people with orders.cancel can cancel, and the reason is kept", async () => {
    const id = await fresh();
    expect((await act(kitchen, id, "cancel", "x")).status).toBe(403);
    const c = await (await act(cashier, id, "cancel", "Guest changed their mind")).json();
    expect(c).toMatchObject({ status: "CANCELLED", cancelReason: "Guest changed their mind" });
    expect(c.items.every((i: { status: string }) => i.status === "CANCELLED")).toBe(true);
    expect((await act(owner, id, "start")).status).toBe(409);
  });
  it("two people tapping at once: one wins, one gets a clear conflict", async () => {
    const id = await fresh();
    const rs = await Promise.all([act(kitchen, id, "start"), act(cashier, id, "start")]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
  });
  it("rejects unknown actions and bad ids", async () => {
    const id = await fresh();
    expect((await act(cashier, id, "explode")).status).toBe(422);
    expect((await act(cashier, "nope", "start")).status).toBe(422);
    expect((await act(cashier, crypto.randomUUID(), "start")).status).toBe(404);
  });
  it("another café can neither see nor move these orders", async () => {
    const id = await fresh();
    expect((await otherOwner.get(`/api/v1/orders/${id}`)).status).toBe(404);
    expect((await act(otherOwner, id, "cancel")).status).toBe(404);
    const list = await (await otherOwner.get("/api/v1/orders?scope=today")).json();
    expect(list.orders.some((o: { id: string }) => o.id === id)).toBe(false);
  });
  it("lists active vs today's orders", async () => {
    const live = await fresh();
    const done = await fresh();
    await act(cashier, done, "cancel");
    const active = (await (await kitchen.get("/api/v1/orders?scope=active")).json()).orders.map((o: { id: string }) => o.id);
    expect(active).toContain(live);
    expect(active).not.toContain(done);
    const today = (await (await cashier.get("/api/v1/orders?scope=today")).json()).orders.map((o: { id: string }) => o.id);
    expect(today).toEqual(expect.arrayContaining([live, done]));
  });
  it("staff can take an order for a table; it goes straight to the kitchen", async () => {
    await setSettings(A.cafe.id, { autoAcceptOrders: false });
    const r = await cashier.post("/api/v1/orders", { tableId: T2.id, items: [line(dosa, { quantity: 3 })], note: "Less spicy" });
    await setSettings(A.cafe.id, { autoAcceptOrders: true });
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({ source: "STAFF", status: "NEW", subtotalPaise: 24000, note: "Less spicy", table: { number: 2 } });
    expect((await kitchen.post("/api/v1/orders", { tableId: T2.id, items: [line(dosa)] })).status).toBe(403);
    expect((await cashier.post("/api/v1/orders", { tableId: crypto.randomUUID(), items: [line(dosa)] })).status).toBe(404);
    expect((await owner.post("/api/v1/orders", { tableId: (await adminDb.table.findFirstOrThrow({ where: { cafeId: B.cafe.id } })).id, items: [line(dosa)] })).status).toBe(404);
  });
  it("signed-out visitors can't touch staff endpoints", async () => {
    for (const p of ["/api/v1/orders", "/api/v1/service-requests", "/api/v1/orders/stream"]) expect((await guest().get(p)).status).toBe(401);
  });
});

describe("live updates (server-sent events)", () => {
  /** Reads an SSE stream until `n` "changed" events have arrived (or time runs out). */
  async function collect(path: string, c: Client, n: number, trigger: () => Promise<unknown>, ms = 15_000) {
    const ctl = new AbortController();
    const res = await c.req(path, { signal: ctl.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    const timer = setTimeout(() => ctl.abort(), ms); // hard deadline so a broken stream fails instead of hanging
    let buf = "", events = 0, triggered = false;
    try {
      while (events < n) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value);
        events = (buf.match(/event: changed/g) ?? []).length;
        if (events >= 1 && !triggered) { triggered = true; await trigger(); }
      }
    } catch { /* aborted by the deadline */ }
    clearTimeout(timer);
    ctl.abort();
    return events;
  }

  it("the kitchen screen is told when a guest places an order", async () => {
    const n = await collect("/api/v1/orders/stream", kitchen, 2, () => place(T2.token, [line(dosa)]));
    expect(n).toBeGreaterThanOrEqual(2);
  });
  it("a diner is told when the kitchen moves their order", async () => {
    const placed = await place(T3.token, [line(dosa)]);
    const n = await collect(`/api/public/tables/${T3.token}/stream`, guest(), 2, () => kitchen.req(`/api/v1/orders/${placed.body.order.id}`, { method: "PATCH", json: { action: "start" } }));
    expect(n).toBeGreaterThanOrEqual(2);
  });
  it("a made-up table token can't open a stream", async () => {
    expect((await guest().get("/api/public/tables/nope/stream")).status).toBe(404);
    expect(BASE).toBeTruthy();
  });
});

describe("asking guests for a mobile number", () => {
  it("is compulsory when the café turns it on, and only if the platform allows it", async () => {
    const scan = async () => (await (await guest().get(`/api/public/tables/${T3.token}`)).json()).ordering.requirePhone;
    await setSettings(A.cafe.id, { requirePhone: true });
    expect(await scan()).toBe(true);
    expect((await place(T3.token, [{ itemId: dosa, quantity: 1 }])).status).toBe(400); // no number, no order
    // The platform can take the option away: guests are no longer asked, even though the café's switch is still on.
    await adminDb.cafe.update({ where: { id: A.cafe.id }, data: { featureFlags: { guestPhone: false } } });
    expect(await scan()).toBe(false);
    await adminDb.cafe.update({ where: { id: A.cafe.id }, data: { featureFlags: {} } });
    await setSettings(A.cafe.id, { requirePhone: false });
  });
});
