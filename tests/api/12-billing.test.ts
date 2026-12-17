import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminDb } from "@/server/db/client";
import { BASE, Client, fileForm, PDF, PNG } from "./client";
import { cleanup, createApprovedCafe, loginAll } from "./fixtures";

type Cafe = Awaited<ReturnType<typeof createApprovedCafe>>;
let A: Cafe, B: Cafe;
let owner: Client, cashier: Client, kitchen: Client, manager: Client, otherOwner: Client;
let tables: { id: string; token: string; number: number }[] = [];
let dosa: string, coffee: string;
let nextTable = 0;

const guest = () => new Client();
const json = async (p: Promise<Response>) => { const r = await p; return { status: r.status, body: await r.json() }; };
const idem = () => `k-${Math.random().toString(36).slice(2)}-${Date.now()}`;
const freshTable = () => tables[nextTable++];

/** Order on a fresh table and return its open visit id. */
async function seat(items: { itemId: string; quantity: number }[] = [{ itemId: dosa, quantity: 2 }], extra: Record<string, unknown> = {}) {
  const table = freshTable();
  const r = await json(guest().post(`/api/public/tables/${table.token}/orders`, { items, ...extra }));
  expect(r.status).toBe(201);
  const session = await adminDb.tableSession.findFirstOrThrow({ where: { tableId: table.id, status: { not: "CLOSED" } } });
  return { table, sessionId: session.id, order: r.body.order };
}
const raise = (c: Client, sessionId: string, body: object = {}) => json(c.put(`/api/v1/billing/sessions/${sessionId}`, body));
const pay = (c: Client, billId: string, amountPaise: number, mode = "CASH", key?: string) =>
  json(c.post(`/api/v1/billing/bills/${billId}/payments`, { mode, amountPaise, idempotencyKey: key }));

beforeAll(async () => {
  [A, B] = [await createApprovedCafe("bilA"), await createApprovedCafe("bilB")];
  [owner, cashier, kitchen, manager, otherOwner] = await loginAll(A.owner.email, A.cashier.email, A.kitchen.email, A.manager.email, B.owner.email);
  await adminDb.cafe.update({ where: { id: A.cafe.id }, data: { gstInclusive: false, serviceChargeBps: 0 } });
  await owner.post("/api/v1/tables/bulk", { count: 30, capacity: 4 });
  tables = (await adminDb.table.findMany({ where: { cafeId: A.cafe.id }, orderBy: { number: "asc" } })).map((t) => ({ id: t.id, token: t.token, number: t.number }));
  const cat = await (await owner.post("/api/v1/menu/categories", { name: "Menu" })).json();
  const item = async (name: string, pricePaise: number) => (await (await owner.post("/api/v1/menu/items", { categoryId: cat.id, name, pricePaise, taxBps: 500 })).json()).id as string;
  dosa = await item("Dosa", 10_000);
  coffee = await item("Coffee", 4000);
});
afterAll(() => cleanup([A?.cafe.id, B?.cafe.id].filter(Boolean)));

describe("raising and paying a bill", () => {
  it("prices the visit on the server, splits payment and frees the table", async () => {
    const { table, sessionId } = await seat([{ itemId: dosa, quantity: 2 }, { itemId: coffee, quantity: 1 }]);
    expect((await adminDb.table.findUniqueOrThrow({ where: { id: table.id } })).status).toBe("OCCUPIED");

    const bill = await raise(cashier, sessionId, { customerName: "Asha", customerPhone: "9876543210" });
    expect(bill.status).toBe(200);
    expect(bill.body.totalPaise).toBe(25_200); // 240.00 + 5% GST
    expect((await adminDb.table.findUniqueOrThrow({ where: { id: table.id } })).status).toBe("AWAITING_BILL");

    // Ordering pauses while the bill is out.
    expect((await guest().post(`/api/public/tables/${table.token}/orders`, { items: [{ itemId: coffee, quantity: 1 }] })).status).toBe(409);

    const part = await pay(cashier, bill.body.id, 10_000, "UPI");
    expect(part.body).toMatchObject({ status: "OPEN", duePaise: 15_200 });
    expect((await pay(cashier, bill.body.id, 999_999)).status).toBe(409); // more than due

    const key = idem();
    const rest = await pay(cashier, bill.body.id, 15_200, "CASH", key);
    expect(rest.status).toBe(201);
    expect(rest.body.status).toBe("PAID");
    const again = await pay(cashier, bill.body.id, 15_200, "CASH", key);
    expect(again.status).toBe(200);
    expect(again.body.replay).toBe(true);
    expect(await adminDb.payment.count({ where: { billId: bill.body.id } })).toBe(2);

    expect((await adminDb.tableSession.findUniqueOrThrow({ where: { id: sessionId } })).status).toBe("CLOSED");
    expect((await adminDb.table.findUniqueOrThrow({ where: { id: table.id } })).status).toBe("FREE");
    const customer = await adminDb.customer.findFirstOrThrow({ where: { cafeId: A.cafe.id, phone: "+919876543210" } });
    expect(customer.visits).toBe(1);

    // A stale tab from the finished visit cannot start adding to the next one.
    const stale = await json(guest().post(`/api/public/tables/${table.token}/orders`, { items: [{ itemId: coffee, quantity: 1 }], visitId: sessionId }));
    expect(stale.status).toBe(409);
    expect(stale.body.error.message).toMatch(/scan/i);

    // The shareable receipt works without signing in, and only with the exact signed link.
    const page = await fetch(BASE + rest.body.receipt);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Dosa");
    expect((await fetch(`${BASE}${rest.body.receipt}x`)).status).toBe(404);
  });

  it("does not let two cashiers over-collect", async () => {
    const { sessionId } = await seat([{ itemId: dosa, quantity: 1 }]);
    const bill = await raise(cashier, sessionId);
    const [x, y] = await Promise.all([pay(cashier, bill.body.id, bill.body.totalPaise), pay(owner, bill.body.id, bill.body.totalPaise)]);
    expect([x.status, y.status].sort()).toEqual([201, 409]);
  });

  it("refuses to bill orders still waiting for confirmation", async () => {
    await adminDb.cafe.update({ where: { id: A.cafe.id }, data: { settings: { autoAcceptOrders: false } } });
    const { sessionId, order } = await seat();
    expect((await raise(cashier, sessionId)).status).toBe(409);
    await cashier.req(`/api/v1/orders/${order.id}`, { method: "PATCH", json: { action: "accept" } });
    expect((await raise(cashier, sessionId)).status).toBe(200);
    await adminDb.cafe.update({ where: { id: A.cafe.id }, data: { settings: {} } });
  });

  it("keeps billing away from the kitchen, other cafés and anonymous callers", async () => {
    const { sessionId } = await seat();
    expect((await kitchen.get("/api/v1/billing/sessions")).status).toBe(403);
    expect((await guest().get("/api/v1/billing/sessions")).status).toBe(401);
    expect((await raise(otherOwner, sessionId)).status).toBe(404);
    const bill = await raise(cashier, sessionId);
    expect((await pay(otherOwner, bill.body.id, 100)).status).toBe(404);
    expect((await otherOwner.post(`/api/v1/billing/bills/${bill.body.id}/print`)).status).toBe(404);
  });
});

describe("discounts, coupons and service charge", () => {
  it("applies a percentage discount and records it; waiters can't", async () => {
    const { sessionId } = await seat([{ itemId: dosa, quantity: 1 }]);
    const waiter = await adminDb.user.update({ where: { id: A.cashier.id }, data: { permissions: ["orders.view", "orders.manage", "billing.collect"] } });
    expect(waiter.permissions).not.toContain("billing.discount");
    await new Promise((r) => setTimeout(r, 5500)); // permission cache
    expect((await raise(cashier, sessionId, { discountType: "PERCENT", discountValue: 1000 })).status).toBe(403);
    await adminDb.user.update({ where: { id: A.cashier.id }, data: { permissions: A.cashier.permissions } });
    await new Promise((r) => setTimeout(r, 5500));

    const bill = await raise(cashier, sessionId, { discountType: "PERCENT", discountValue: 1000 });
    expect(bill.body.totalPaise).toBe(9500); // 90 + 5% = 94.50 → ₹95
    expect(await adminDb.auditLog.count({ where: { cafeId: A.cafe.id, action: "bill.discount" } })).toBeGreaterThan(0);
    expect((await raise(cashier, sessionId, { discountType: "PERCENT", discountValue: 20_000 })).status).toBe(422);
  });

  it("validates coupons and counts their use only when paid", async () => {
    expect((await cashier.post("/api/v1/coupons", { code: "nope", type: "FLAT", value: 100 })).status).toBe(403);
    const c = await json(manager.post("/api/v1/coupons", { code: "save20", type: "FLAT", value: 2000, minOrderPaise: 15_000, usageLimit: 1 }));
    expect(c.status).toBe(201);
    expect(c.body.code).toBe("SAVE20");
    expect((await manager.post("/api/v1/coupons", { code: "SAVE20", type: "FLAT", value: 100 })).status).toBe(409);

    const small = await seat([{ itemId: dosa, quantity: 1 }]);
    expect((await raise(cashier, small.sessionId, { couponCode: "SAVE20" })).status).toBe(409);
    expect((await raise(cashier, small.sessionId, { couponCode: "MISSING" })).status).toBe(400);

    const big = await seat([{ itemId: dosa, quantity: 2 }]);
    const bill = await raise(cashier, big.sessionId, { couponCode: "save20" });
    expect(bill.body.totalPaise).toBe(18_900);
    expect((await adminDb.coupon.findUniqueOrThrow({ where: { id: c.body.id } })).usedCount).toBe(0);
    await pay(cashier, bill.body.id, bill.body.totalPaise);
    expect((await adminDb.coupon.findUniqueOrThrow({ where: { id: c.body.id } })).usedCount).toBe(1);

    const next = await seat([{ itemId: dosa, quantity: 2 }]);
    expect((await raise(cashier, next.sessionId, { couponCode: "SAVE20" })).status).toBe(409);
  });

  it("lets the guest decline the service charge", async () => {
    await adminDb.cafe.update({ where: { id: A.cafe.id }, data: { serviceChargeBps: 1000 } });
    const { sessionId } = await seat([{ itemId: dosa, quantity: 1 }]);
    expect((await raise(cashier, sessionId)).body.totalPaise).toBe(11_600); // 110 + 5.50 → ₹116
    expect((await raise(cashier, sessionId, { serviceChargeWaived: true })).body.totalPaise).toBe(10_500);
    await adminDb.cafe.update({ where: { id: A.cafe.id }, data: { serviceChargeBps: 0 } });
  });
});

describe("changing a running table", () => {
  it("removes one dish and keeps the bill in step", async () => {
    const { sessionId, order } = await seat([{ itemId: dosa, quantity: 1 }, { itemId: coffee, quantity: 1 }]);
    const bill = await raise(cashier, sessionId);
    expect(bill.body.totalPaise).toBe(14_700);
    const coffeeLine = order.items.find((i: { name: string }) => i.name === "Coffee");
    const r = await json(cashier.req(`/api/v1/orders/${order.id}/items/${coffeeLine.id}`, { method: "DELETE", json: { reason: "Spilled" } }));
    expect(r.status).toBe(200);
    expect(r.body.subtotalPaise).toBe(10_000);
    expect((await adminDb.bill.findUniqueOrThrow({ where: { id: bill.body.id } })).totalPaise).toBe(10_500);
  });

  it("moves a visit to a free table, but not onto an occupied one", async () => {
    const one = await seat(), two = await seat();
    const free = freshTable();
    expect((await cashier.post(`/api/v1/billing/sessions/${one.sessionId}/move`, { tableId: two.table.id })).status).toBe(409);
    expect((await cashier.post(`/api/v1/billing/sessions/${one.sessionId}/move`, { tableId: free.id })).status).toBe(200);
    expect((await adminDb.tableSession.findUniqueOrThrow({ where: { id: one.sessionId } })).tableId).toBe(free.id);
    expect((await adminDb.table.findUniqueOrThrow({ where: { id: one.table.id } })).status).toBe("FREE");
  });

  it("merges two tables into one bill", async () => {
    const one = await seat([{ itemId: dosa, quantity: 1 }]), two = await seat([{ itemId: coffee, quantity: 1 }]);
    expect((await cashier.post(`/api/v1/billing/sessions/${one.sessionId}/merge`, { intoSessionId: two.sessionId })).status).toBe(200);
    expect((await raise(cashier, two.sessionId)).body.totalPaise).toBe(14_700);
    expect((await adminDb.tableSession.findUniqueOrThrow({ where: { id: one.sessionId } })).status).toBe("CLOSED");
  });

  it("reopens an unpaid bill, and lets only owner/manager void a paid one", async () => {
    const { table, sessionId } = await seat();
    await raise(cashier, sessionId);
    expect((await cashier.post(`/api/v1/billing/sessions/${sessionId}/reopen`)).status).toBe(200);
    expect((await guest().post(`/api/public/tables/${table.token}/orders`, { items: [{ itemId: coffee, quantity: 1 }] })).status).toBe(201);
    const bill = await raise(cashier, sessionId);
    await pay(cashier, bill.body.id, bill.body.totalPaise);
    expect((await cashier.post(`/api/v1/billing/bills/${bill.body.id}/void`, { reason: "mistake" })).status).toBe(403);
    expect((await owner.post(`/api/v1/billing/bills/${bill.body.id}/void`, { reason: "mistake" })).status).toBe(200);
    expect(await adminDb.payment.count({ where: { billId: bill.body.id, status: "REFUNDED" } })).toBe(1);
  });
});

describe("guest ordering rules", () => {
  const set = (settings: object) => adminDb.cafe.update({ where: { id: A.cafe.id }, data: { settings, latitude: 14.4644, longitude: 75.9218 } });
  afterAll(() => set({}));

  it("enforces minimum order, phone and location when the café asks", async () => {
    const t = freshTable();
    const order = (extra: object) => json(guest().post(`/api/public/tables/${t.token}/orders`, { items: [{ itemId: coffee, quantity: 1 }], ...extra }));
    await set({ minOrderPaise: 10_000 });
    expect((await order({})).status).toBe(400);
    expect(await adminDb.tableSession.count({ where: { tableId: t.id } })).toBe(0); // fully rolled back

    await set({ requirePhone: true });
    expect((await order({})).status).toBe(400);
    expect((await order({ guestPhone: "123" })).status).toBe(422);

    await set({ geofence: { enabled: true, radiusM: 200 } });
    expect((await order({})).status).toBe(400);
    expect((await order({ location: { lat: 12.97, lng: 77.59 } })).status).toBe(403);
    expect((await order({ location: { lat: 14.4645, lng: 75.9219 } })).status).toBe(201);
  });

  it("applies happy-hour prices to the menu and the order alike", async () => {
    await set({ happyHour: { enabled: true, days: [0, 1, 2, 3, 4, 5, 6], from: "00:00", to: "23:59", percentOff: 25, categoryIds: [] } });
    const t = freshTable();
    const menu = await (await guest().get(`/api/public/tables/${t.token}`)).json();
    expect(menu.menu[0].items.find((i: { id: string }) => i.id === coffee).pricePaise).toBe(3000);
    const r = await json(guest().post(`/api/public/tables/${t.token}/orders`, { items: [{ itemId: coffee, quantity: 1 }] }));
    expect(r.body.order.subtotalPaise).toBe(3000);
  });
});

describe("payment settings and online payments", () => {
  const secret = "test_key_secret_123", webhookSecret = "hook_secret_123";
  const hmac = (data: string, key: string) => createHmac("sha256", key).update(data).digest("hex");

  it("keeps UPI payments behind the paid add-on", async () => {
    const setUpi = (upiId: string) => owner.req("/api/v1/settings", { method: "PATCH", json: { billing: { upiId } } });
    expect((await json(owner.get("/api/v1/settings"))).body.upiAddon).toBe(false);
    expect((await setUpi("cafe@okaxis")).status).toBe(403);
    expect((await owner.req("/api/v1/settings", { method: "PATCH", json: { billing: { footerNote: "Hi" } } })).status).toBe(200); // other billing options are unaffected

    // Even a UPI ID that was saved earlier shows nothing to guests while the add-on is off.
    await adminDb.cafe.update({ where: { id: A.cafe.id }, data: { settings: { billing: { upiId: "cafe@okaxis" } } } });
    const { table } = await seat([{ itemId: dosa, quantity: 1 }]);
    expect((await json(guest().get(`/api/public/tables/${table.token}/bill`))).body.bill).toMatchObject({ upi: null, upiId: null, scanner: null, ownScanner: false });
    expect((await guest().post(`/api/public/tables/${table.token}/service`, { type: "PAID_UPI" })).status).toBe(409);

    await adminDb.cafe.update({ where: { id: A.cafe.id }, data: { featureFlags: { upiPayments: true } } });
    expect((await json(owner.get("/api/v1/settings"))).body.upiAddon).toBe(true);
    expect((await json(guest().get(`/api/public/tables/${table.token}/bill`))).body.bill).toMatchObject({ upiId: "cafe@okaxis" });
    expect((await guest().post(`/api/public/tables/${table.token}/service`, { type: "PAID_UPI" })).status).toBe(201);
  });

  it("stores gateway secrets sealed and never returns them; managers can't touch them", async () => {
    const body = { razorpay: { keyId: "rzp_test_abc123", keySecret: secret, webhookSecret }, billing: { upiId: "cafe@okaxis" } };
    expect((await manager.req("/api/v1/settings", { method: "PATCH", json: body })).status).toBe(403);
    const r = await json(owner.req("/api/v1/settings", { method: "PATCH", json: body }));
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain(secret);
    const stored = await adminDb.cafe.findUniqueOrThrow({ where: { id: A.cafe.id }, select: { settings: true } });
    expect(JSON.stringify(stored.settings)).not.toContain(secret);
    expect((await owner.req("/api/v1/settings", { method: "PATCH", json: { billing: { upiId: "not a upi id" } } })).status).toBe(422);
  });

  it("shows the guest the full bill with a UPI link", async () => {
    const { table } = await seat([{ itemId: dosa, quantity: 1 }]);
    const r = await json(guest().get(`/api/public/tables/${table.token}/bill`));
    expect(r.body.bill).toMatchObject({ totalPaise: 10_500, duePaise: 10_500, online: true });
    expect(r.body.bill.upi).toContain("am=105.00");
  });

  it("lets only the owner add a payment scanner, and shows it to the guest", async () => {
    const upload = (c: Client, data = PNG) => c.req("/api/v1/uploads", { method: "POST", body: fileForm("upiqr", data, "scanner.png", "image/png") });
    expect((await upload(manager)).status).toBe(403);
    expect((await upload(owner, PDF)).status).toBe(400);
    const { key } = await (await upload(owner)).json();
    const save = (c: Client, upiQrKey: string) => c.req("/api/v1/settings", { method: "PATCH", json: { billing: { upiQrKey } } });

    const { table } = await seat([{ itemId: dosa, quantity: 1 }]);
    const view = async () => (await json(guest().get(`/api/public/tables/${table.token}/bill`))).body.bill;
    const before = await view(); // no upload yet: a scanner is made from the UPI ID
    expect(before).toMatchObject({ ownScanner: false, upiId: "cafe@okaxis" });
    expect(before.scanner).toMatch(/^data:image\/png;base64,/);

    expect((await save(manager, key)).status).toBe(403);
    expect((await save(owner, `public/${"0".repeat(32)}.png`)).status).toBe(400);
    expect((await save(owner, "private/../secret.png")).status).toBe(422);
    expect((await save(owner, key)).status).toBe(200);
    const after = await view();
    expect(after).toMatchObject({ ownScanner: true, scanner: `/api/files/${key}` });
    expect((await guest().get(after.scanner)).status).toBe(200);

    // Saving other billing options keeps the scanner.
    expect((await owner.req("/api/v1/settings", { method: "PATCH", json: { billing: { footerNote: "Come again" } } })).status).toBe(200);
    expect((await view()).ownScanner).toBe(true);
  });

  it("tells the staff when a guest says they paid, until the bill is closed", async () => {
    const empty = freshTable();
    expect((await guest().post(`/api/public/tables/${empty.token}/service`, { type: "PAID_UPI" })).status).toBe(409);

    const { table, sessionId } = await seat([{ itemId: dosa, quantity: 1 }]);
    const claim = () => json(guest().post(`/api/public/tables/${table.token}/service`, { type: "PAID_UPI" }));
    expect((await claim()).status).toBe(201);
    expect((await claim()).body.alreadyRequested).toBe(true);

    const waiting = async () => (await (await cashier.get("/api/v1/service-requests")).json()).requests
      .filter((r: { type: string; table: { number: number } }) => r.type === "PAID_UPI" && r.table.number === table.number);
    expect(await waiting()).toHaveLength(1);
    // Saying so is not paying: nothing is recorded until the staff do it.
    const bill = await raise(cashier, sessionId);
    expect((await adminDb.bill.findUniqueOrThrow({ where: { id: bill.body.id } })).status).toBe("OPEN");
    expect(await adminDb.payment.count({ where: { billId: bill.body.id } })).toBe(0);

    await pay(cashier, bill.body.id, bill.body.totalPaise, "UPI");
    expect(await waiting()).toHaveLength(0);
  });

  it("closes the bill only on a correctly signed webhook, once", async () => {
    const { table, sessionId } = await seat([{ itemId: dosa, quantity: 1 }]);
    const bill = await raise(cashier, sessionId);
    // Stand in for the gateway order the "Pay online" button would create.
    const orderRef = `order_${Date.now()}`;
    await adminDb.payment.create({ data: { cafeId: A.cafe.id, billId: bill.body.id, mode: "RAZORPAY", status: "PENDING", amountPaise: 10_500, providerRef: orderRef } });

    const raw = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_1", order_id: orderRef } } } });
    const hook = (signature: string) => fetch(`${BASE}/api/public/webhooks/razorpay/${A.cafe.slug}`, { method: "POST", headers: { "x-razorpay-signature": signature, "x-forwarded-for": "10.9.9.9" }, body: raw });
    expect((await hook(hmac(raw, "wrong"))).status).toBe(401);
    expect((await adminDb.bill.findUniqueOrThrow({ where: { id: bill.body.id } })).status).toBe("OPEN");
    expect((await hook(hmac(raw, webhookSecret))).status).toBe(200);
    expect((await (await hook(hmac(raw, webhookSecret))).json()).replay).toBe(true);
    const paid = await adminDb.bill.findUniqueOrThrow({ where: { id: bill.body.id } });
    expect(paid).toMatchObject({ status: "PAID", paidPaise: 10_500 });

    const bad = await guest().post(`/api/public/tables/${table.token}/pay/verify`, { razorpay_order_id: orderRef, razorpay_payment_id: "pay_1", razorpay_signature: "0".repeat(64) });
    expect(bad.status).toBe(400);
    const good = await json(guest().post(`/api/public/tables/${table.token}/pay/verify`, { razorpay_order_id: orderRef, razorpay_payment_id: "pay_1", razorpay_signature: hmac(`${orderRef}|pay_1`, secret) }));
    expect(good.body.status).toBe("PAID");
  });
});

describe("print agent", () => {
  it("delivers each job once to the paired printer only", async () => {
    const mk = async (purpose: string) => (await json(owner.post("/api/v1/printers", { name: `${purpose} printer`, purpose }))).body;
    const billPrinter = await mk("BILL"), kitchenPrinter = await mk("KITCHEN");
    const token = (await json(owner.post(`/api/v1/printers/${billPrinter.id}/pair`))).body.token as string;
    const kToken = (await json(owner.post(`/api/v1/printers/${kitchenPrinter.id}/pair`))).body.token as string;
    expect((await cashier.post(`/api/v1/printers/${billPrinter.id}/pair`)).status).toBe(403);

    const agent = (t: string) => json(guest().get("/api/agent/jobs", { authorization: `Bearer ${t}` }));
    expect((await agent("cpa_aaaaaaaaaaaaaaaaaaaaaaaa")).status).toBe(401);

    const { sessionId } = await seat([{ itemId: dosa, quantity: 1 }]);
    const kot = await agent(kToken);
    expect(kot.body.jobs.map((j: { kind: string }) => j.kind)).toContain("KOT");

    const bill = await raise(cashier, sessionId);
    await pay(cashier, bill.body.id, bill.body.totalPaise);
    const first = await agent(token);
    expect(first.body.jobs).toHaveLength(1);
    expect(Buffer.from(first.body.jobs[0].data, "base64").toString("latin1")).toContain("TOTAL");
    expect((await agent(token)).body.jobs).toHaveLength(0); // claimed, not handed out twice

    const ack = (t: string, id: string) => guest().post(`/api/agent/jobs/${id}`, { ok: true }, { authorization: `Bearer ${t}` });
    expect((await ack(kToken, first.body.jobs[0].id)).status).toBe(404); // not this printer's job
    expect((await ack(token, first.body.jobs[0].id)).status).toBe(200);
  });
});
