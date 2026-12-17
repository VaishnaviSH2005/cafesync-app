import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminDb } from "@/server/db/client";
import { Client, uid } from "./client";
import { adminClient, cleanup, createApprovedCafe, login, loginAll } from "./fixtures";

type Cafe = Awaited<ReturnType<typeof createApprovedCafe>>;
let A: Cafe, B: Cafe;
let admin: Client, owner: Client, manager: Client, cashier: Client, kitchen: Client, otherOwner: Client;
const planIds: string[] = [];
const announcementIds: string[] = [];

const json = async (p: Promise<Response>) => { const r = await p; return { status: r.status, body: await r.json() }; };
const patch = (c: Client, path: string, body: object) => c.req(path, { method: "PATCH", json: body });
const del = (c: Client, path: string) => c.req(path, { method: "DELETE" });

beforeAll(async () => {
  [A, B] = [await createApprovedCafe("teamA"), await createApprovedCafe("teamB")];
  [owner, manager, cashier, kitchen, otherOwner] = await loginAll(A.owner.email, A.manager.email, A.cashier.email, A.kitchen.email, B.owner.email);
  admin = await adminClient();
});
afterAll(async () => {
  await cleanup([A?.cafe.id, B?.cafe.id].filter(Boolean));
  await adminDb.announcement.deleteMany({ where: { id: { in: announcementIds } } });
  await adminDb.plan.deleteMany({ where: { id: { in: planIds } } });
});

describe("staff accounts", () => {
  const email = () => `new-${uid()}@test.local`;

  it("creates a login that works, with exactly the preset's permissions", async () => {
    const address = email();
    const r = await json(owner.post("/api/v1/staff", { name: "Ravi", email: address, preset: "KITCHEN" }));
    expect(r.status).toBe(201);
    const ravi = await login(address, r.body.tempPassword);
    expect((await ravi.get("/api/v1/billing/sessions")).status).toBe(403);
    expect((await owner.post("/api/v1/staff", { name: "Twin", email: address, preset: "WAITER" })).status).toBe(409);

    // Switching them off ends the session they already have.
    expect((await patch(owner, `/api/v1/staff/${r.body.id}`, { isActive: false })).status).toBe(200);
    expect((await ravi.me()).status).toBe(401);
  });

  it("stops people granting themselves more than they have", async () => {
    expect((await cashier.get("/api/v1/staff")).status).toBe(403);
    expect((await manager.post("/api/v1/staff", { name: "Boss", email: email(), role: "MANAGER" })).status).toBe(403);
    expect((await manager.post("/api/v1/staff", { name: "Keys", email: email(), preset: "CUSTOM", permissions: ["cafe.billing.manage"] })).status).toBe(403);
    expect((await manager.post("/api/v1/staff", { name: "Admin", email: email(), preset: "CUSTOM", permissions: ["platform.cafes.manage"] })).status).toBe(400);
    expect((await patch(manager, `/api/v1/staff/${A.owner.id}`, { name: "Hijack" })).status).toBe(403);
    expect((await patch(manager, `/api/v1/staff/${A.manager.id}`, { role: "STAFF" })).status).toBe(403);
    expect((await patch(otherOwner, `/api/v1/staff/${A.cashier.id}`, { name: "Cross" })).status).toBe(404);
  });

  it("resets a password and removes an account while freeing its email", async () => {
    const address = email();
    const made = await json(owner.post("/api/v1/staff", { name: "Temp", email: address, preset: "WAITER" }));
    const reset = await json(owner.post(`/api/v1/staff/${made.body.id}/reset-password`));
    expect(await new Client().login(address, made.body.tempPassword)).toBe(false);
    expect(await new Client().login(address, reset.body.tempPassword)).toBe(true);
    expect((await del(owner, `/api/v1/staff/${made.body.id}`)).status).toBe(200);
    expect((await owner.post("/api/v1/staff", { name: "Again", email: address, preset: "WAITER" })).status).toBe(201);
  });

  it("tracks a cash shift", async () => {
    expect((await json(cashier.post("/api/v1/shifts", { action: "start", openingCashPaise: 100_000 }))).body.shift.openingCashPaise).toBe(100_000);
    expect((await cashier.post("/api/v1/shifts", { action: "start" })).status).toBe(409);
    expect((await cashier.post("/api/v1/shifts", { action: "end", closingCashPaise: 100_000 })).status).toBe(200);
    expect((await cashier.post("/api/v1/shifts", { action: "end" })).status).toBe(409);
  });
});

describe("reports", () => {
  it("counts only paid bills and exports CSV", async () => {
    const table = await adminDb.table.create({ data: { cafeId: A.cafe.id, number: 90, capacity: 2, token: `rep-${uid()}${uid()}` } });
    const cat = await (await owner.post("/api/v1/menu/categories", { name: "Reports" })).json();
    const item = await (await owner.post("/api/v1/menu/items", { categoryId: cat.id, name: "=SUM(A1)", pricePaise: 10_000, taxBps: 500 })).json();
    await adminDb.cafe.update({ where: { id: A.cafe.id }, data: { gstInclusive: false, serviceChargeBps: 0 } });
    const guest = new Client();
    expect((await guest.post(`/api/public/tables/${table.token}/orders`, { items: [{ itemId: item.id, quantity: 2 }] })).status).toBe(201);
    const session = await adminDb.tableSession.findFirstOrThrow({ where: { tableId: table.id } });
    const bill = await (await cashier.put(`/api/v1/billing/sessions/${session.id}`, {})).json();

    let report = await json(owner.get("/api/v1/reports"));
    expect(report.body.summary.sales).toBe(0); // raised but unpaid
    await cashier.post(`/api/v1/billing/bills/${bill.id}/payments`, { mode: "UPI", amountPaise: bill.totalPaise });
    report = await json(owner.get("/api/v1/reports"));
    expect(report.body.summary).toMatchObject({ sales: 21_000, bills: 1, cgst: 500, sgst: 500 });
    expect(report.body.modes).toEqual([expect.objectContaining({ name: "UPI", paise: 21_000 })]);
    expect(report.body.periods).toHaveLength(7);
    expect(report.body.items[0]).toMatchObject({ qty: 2, paise: 20_000 });

    const csv = await owner.get("/api/v1/reports?csv=items");
    expect(csv.headers.get("content-type")).toContain("text/csv");
    expect(await csv.text()).toContain("'=SUM(A1)"); // can't run as a spreadsheet formula
    expect((await json(otherOwner.get("/api/v1/reports"))).body.summary.sales).toBe(0);
    expect((await cashier.get("/api/v1/reports")).status).toBe(403);
    expect((await owner.get("/api/v1/reports?from=2026-02-02&to=2026-01-01")).status).toBe(400);

    // One rating per visit, and the café can answer it.
    const rate = (body: object) => new Client().post(`/api/public/tables/${table.token}/feedback`, body);
    expect((await rate({ visitId: session.id, rating: 9 })).status).toBe(422);
    expect((await rate({ visitId: session.id, rating: 4, comment: "Lovely" })).status).toBe(201);
    expect((await rate({ visitId: session.id, rating: 5 })).status).toBe(409);
    const review = await adminDb.feedback.findFirstOrThrow({ where: { sessionId: session.id } });
    expect((await patch(otherOwner, `/api/v1/feedback/${review.id}`, { reply: "x" })).status).toBe(404);
    expect((await patch(owner, `/api/v1/feedback/${review.id}`, { reply: "Thank you" })).status).toBe(200);
  });
});

describe("plans, limits and invoices", () => {
  it("limits what a café can add, and pauses guest ordering once expired", async () => {
    const plan = await json(admin.post("/api/admin/plans", { code: `T_${uid().toUpperCase()}`, name: "Tiny", pricePaise: 50_000, intervalDays: 30, maxTables: 2, maxStaff: 10, maxMenuItems: 50 }));
    expect(plan.status).toBe(201);
    planIds.push(plan.body.id);
    expect((await owner.post("/api/admin/plans", {})).status).toBe(403);

    const assigned = await json(admin.post(`/api/admin/cafes/${B.cafe.id}/subscription`, { planId: plan.body.id, days: 30 }));
    expect(assigned.status).toBe(201);
    expect(assigned.body.invoice).toMatch(/^INV-\d{4}-\d{5}$/);
    const invoice = await adminDb.invoice.findFirstOrThrow({ where: { cafeId: B.cafe.id } });
    expect(invoice).toMatchObject({ amountPaise: 50_000, taxPaise: 9000, status: "DUE" });
    expect((await patch(admin, `/api/admin/invoices/${invoice.id}`, { action: "paid" })).status).toBe(200);
    expect((await patch(admin, `/api/admin/invoices/${invoice.id}`, { action: "void" })).status).toBe(409);

    expect((await otherOwner.post("/api/v1/tables/bulk", { count: 3, capacity: 2 })).status).toBe(409);
    expect((await otherOwner.post("/api/v1/tables/bulk", { count: 2, capacity: 2 })).status).toBe(201);
    expect((await otherOwner.post("/api/v1/tables", { number: 9, capacity: 2 })).status).toBe(409);

    const table = await adminDb.table.findFirstOrThrow({ where: { cafeId: B.cafe.id } });
    const scan = async () => (await json(new Client().get(`/api/public/tables/${table.token}`))).body.ordering.enabled;
    expect(await scan()).toBe(true);
    await adminDb.subscription.updateMany({ where: { cafeId: B.cafe.id }, data: { expiresAt: new Date(Date.now() - 30 * 86_400_000) } });
    expect(await scan()).toBe(false);
  });

  it("lets the platform switch features off per café", async () => {
    expect((await admin.put(`/api/admin/cafes/${A.cafe.id}/features`, { ordering: false })).status).toBe(200);
    const table = await adminDb.table.findFirstOrThrow({ where: { cafeId: A.cafe.id } });
    expect((await json(new Client().get(`/api/public/tables/${table.token}`))).body.ordering.enabled).toBe(false);
    await admin.put(`/api/admin/cafes/${A.cafe.id}/features`, { ordering: true });
    expect((await owner.put(`/api/admin/cafes/${A.cafe.id}/features`, { ordering: false })).status).toBe(403);
  });

  it("lets the platform take whole areas away from one café, at once and for everyone in it", async () => {
    const features = (cafeId: string, body: object) => admin.put(`/api/admin/cafes/${cafeId}/features`, body);
    const noSuchReview = `/api/v1/feedback/${crypto.randomUUID()}`;
    // Reports and the guest list are on by default.
    expect((await owner.get("/api/v1/reports")).status).toBe(200);
    expect((await patch(owner, noSuchReview, { reply: "Thanks" })).status).toBe(404);

    expect((await features(A.cafe.id, { reports: false, customers: false })).status).toBe(200);
    expect((await owner.get("/api/v1/reports")).status).toBe(403);
    expect((await manager.get("/api/v1/reports")).status).toBe(403);
    expect((await patch(owner, noSuchReview, { reply: "Thanks" })).status).toBe(403);
    expect((await owner.get("/api/v1/tables")).status).toBe(200); // everything else keeps working
    expect((await otherOwner.get("/api/v1/reports")).status).toBe(200); // another café is untouched

    // Guests' mobile number: the café can't switch it on once the platform has blocked it.
    expect((await features(A.cafe.id, { guestPhone: false })).status).toBe(200);
    expect((await patch(owner, "/api/v1/settings", { requirePhone: true })).status).toBe(403);
    expect((await features(A.cafe.id, { reports: true, customers: true, guestPhone: true })).status).toBe(200);
    expect((await owner.get("/api/v1/reports")).status).toBe(200);
    expect((await patch(owner, "/api/v1/settings", { requirePhone: true })).status).toBe(200);
    await patch(owner, "/api/v1/settings", { requirePhone: false });
  });

  it("switches the paid UPI add-on on for one café and bills it once", async () => {
    const features = (c: Client, cafeId: string, body: object) => json(c.put(`/api/admin/cafes/${cafeId}/features`, body));
    const flags = async (id: string) => (await adminDb.cafe.findUniqueOrThrow({ where: { id }, select: { featureFlags: true } })).featureFlags as { upiPayments?: boolean };
    expect((await features(owner, A.cafe.id, { upiPayments: true })).status).toBe(403); // owners can't give themselves paid extras
    expect((await flags(A.cafe.id)).upiPayments).toBeUndefined();

    const on = await features(admin, A.cafe.id, { upiPayments: true, invoice: true });
    expect(on.status).toBe(200);
    expect(on.body.invoice).toMatch(/^INV-\d{4}-\d{5}$/);
    expect(await adminDb.invoice.findFirstOrThrow({ where: { cafeId: A.cafe.id, number: on.body.invoice } })).toMatchObject({ amountPaise: 49_900, taxPaise: 8982, status: "DUE" });
    expect((await flags(A.cafe.id)).upiPayments).toBe(true);
    expect((await flags(B.cafe.id)).upiPayments).toBeUndefined(); // another café is untouched

    // Already on: switching it on again must not bill twice. Other features keep their values.
    expect((await features(admin, A.cafe.id, { upiPayments: true, invoice: true })).body.invoice).toBeNull();
    expect(await adminDb.invoice.count({ where: { cafeId: A.cafe.id } })).toBe(1);
    expect((await features(admin, A.cafe.id, { upiPayments: false })).status).toBe(200);
    expect((await flags(A.cafe.id)).upiPayments).toBe(false);
    // Switching on without asking for an invoice raises none.
    expect((await features(admin, A.cafe.id, { upiPayments: true })).body.invoice).toBeNull();
    expect(await adminDb.invoice.count({ where: { cafeId: A.cafe.id } })).toBe(1);
  });
});

describe("announcements and support", () => {
  it("broadcasts only through the platform", async () => {
    const a = await json(admin.post("/api/admin/announcements", { title: "Maintenance", body: "Sunday 2am", plans: [] }));
    expect(a.status).toBe(201);
    announcementIds.push(a.body.id);
    expect((await owner.post("/api/admin/announcements", { title: "Nope", body: "Nope" })).status).toBe(403);
  });

  it("carries a conversation between a café and support, privately", async () => {
    const t = await json(owner.post("/api/v1/tickets", { subject: "Printer", body: "It will not print" }));
    expect(t.status).toBe(201);
    expect((await admin.post(`/api/admin/tickets/${t.body.id}`, { body: "Check the cable", status: "PENDING" })).status).toBe(201);
    const mine = await json(owner.get("/api/v1/tickets"));
    expect(mine.body.tickets[0].messages.map((m: { fromAdmin: boolean }) => m.fromAdmin)).toEqual([false, true]);
    expect((await json(otherOwner.get("/api/v1/tickets"))).body.tickets).toHaveLength(0);
    expect((await otherOwner.post(`/api/v1/tickets/${t.body.id}`, { body: "peek" })).status).toBe(404);
    expect((await kitchen.get("/api/v1/tickets")).status).toBe(403);
  });
});

describe("a café's data", () => {
  it("exports without secrets and deletes only after suspension", async () => {
    await adminDb.cafe.update({ where: { id: B.cafe.id }, data: { settings: { razorpay: { keyId: "rzp_test_x", keySecret: "sealed-value" } } } });
    const out = await admin.get(`/api/admin/cafes/${B.cafe.id}/export`);
    expect(out.status).toBe(200);
    const text = await out.text();
    expect(text).toContain(B.cafe.name);
    expect(text).not.toContain("sealed-value");
    expect(text).not.toContain("passwordHash");

    expect((await admin.post(`/api/admin/cafes/${B.cafe.id}/delete`)).status).toBe(409);
    await adminDb.cafe.update({ where: { id: B.cafe.id }, data: { status: "SUSPENDED" } });
    expect((await admin.post(`/api/admin/cafes/${B.cafe.id}/delete`)).status).toBe(200);
    expect(await new Client().login(B.owner.email, B.password)).toBe(false);
  });
});

describe("changing your own password", () => {
  it("needs the current one and signs you out", async () => {
    expect((await manager.post("/api/v1/me/password", { current: "wrong", next: "another-pass-9" })).status).toBe(400);
    expect((await manager.post("/api/v1/me/password", { current: A.password, next: "another-pass-9" })).status).toBe(200);
    expect((await manager.me()).status).toBe(401);
    expect(await new Client().login(A.manager.email, "another-pass-9")).toBe(true);
  });
});
