import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { istParts } from "@/lib/reservation-rules";
import { adminDb } from "@/server/db/client";
import { Client, randomMobile } from "./client";
import { cleanup, createApprovedCafe, loginAll, futureSlot, login } from "./fixtures";

type Cafe = Awaited<ReturnType<typeof createApprovedCafe>>;
let A: Cafe, B: Cafe;
let owner: Client, cashier: Client, kitchen: Client, otherOwner: Client;
let tables: { id: string; number: number; capacity: number }[] = [];

beforeAll(async () => {
  [A, B] = [await createApprovedCafe("resA"), await createApprovedCafe("resB")];
  [owner, cashier, kitchen, otherOwner] = await loginAll(A.owner.email, A.cashier.email, A.kitchen.email, B.owner.email);
  await owner.post("/api/v1/tables/bulk", { count: 3, capacity: 4 });
  await owner.post("/api/v1/tables", { number: 10, capacity: 2 });
  tables = (await (await owner.get("/api/v1/tables")).json()).tables;
});
afterAll(async () => { await cleanup([A.cafe.id, B.cafe.id]); });

const T = (n: number) => tables.find((t) => t.number === n)!;
const guest = () => new Client();
const page = async (q = "", c = guest()) => (await c.get(`/api/public/cafes/${A.cafe.slug}${q}`)).json();

/** The full guest journey: OTP → book. */
async function book(opts: { tableNo?: number; phone?: string; party?: number; date?: string; time?: string; name?: string; code?: string; client?: Client } = {}) {
  const c = opts.client ?? guest();
  const phone = opts.phone ?? randomMobile();
  const slot = futureSlot(2, "19:00");
  const sent = await (await c.post(`/api/public/cafes/${A.cafe.slug}/otp`, { phone })).json();
  const res = await c.post(`/api/public/cafes/${A.cafe.slug}/reservations`, {
    tableId: T(opts.tableNo ?? 1).id, guestName: opts.name ?? "Meera Shetty", guestPhone: phone, partySize: opts.party ?? 2,
    date: opts.date ?? slot.date, time: opts.time ?? slot.time, code: opts.code ?? sent.devCode,
  });
  return { res, json: await res.json(), phone, devCode: sent.devCode as string, client: c };
}

describe("public café page", () => {
  it("shows the profile, floor plan and menu to anyone — with no private data", async () => {
    const p = await page();
    expect(p.cafe).toMatchObject({ slug: A.cafe.slug, name: A.cafe.name, locality: "MCC B Block" });
    expect(p.tables.map((t: { number: number }) => t.number)).toEqual([1, 2, 3, 10]);
    expect(p.tables[0]).toMatchObject({ posX: expect.any(Number), posY: expect.any(Number), shape: "SQUARE", state: "free" });
    expect(p.reservations).toMatchObject({ enabled: true, durationMin: 90, autoConfirm: false });
    const raw = JSON.stringify(p);
    for (const secret of ["fssai", "gstin", "pan", "passwordHash", A.owner.email, A.cafe.id, '"token"']) expect(raw).not.toContain(secret);
  });
  it("unknown, pending and suspended cafés are 404", async () => {
    expect((await guest().get("/api/public/cafes/no-such-cafe")).status).toBe(404);
    const pending = await adminDb.cafe.create({ data: { slug: `pend-${Date.now()}`, name: "Pending", status: "PENDING", phones: [], cuisines: [] } });
    expect((await guest().get(`/api/public/cafes/${pending.slug}`)).status).toBe(404);
    await adminDb.cafe.delete({ where: { id: pending.id } });
  });
  it("marks tables free / booked / too small for a chosen slot", async () => {
    const slot = futureSlot(4, "20:00");
    expect((await book({ ...slot, tableNo: 2, date: slot.date, time: slot.time })).res.status).toBe(201);
    const p = await page(`?date=${slot.date}&time=${slot.time}&party=3`);
    const state = Object.fromEntries(p.tables.map((t: { number: number; state: string }) => [t.number, t.state]));
    expect(state).toEqual({ 1: "free", 2: "booked", 3: "free", 10: "too_small" });
    const other = await page(`?date=${slot.date}&time=21:30&party=2`); // 90 min later is free again
    expect(other.tables.find((t: { number: number }) => t.number === 2).state).toBe("free"); // 20:00–21:30 ends exactly when 21:30 starts
  });
  it("tells the guest why a slot can't be booked", async () => {
    const closed = await page(`?date=${futureSlot(3).date}&time=03:00&party=2`);
    expect(closed.slot.problem).toMatch(/isn't open/);
    expect((await guest().get(`/api/public/cafes/${A.cafe.slug}?date=2026-02-31&time=19:00`)).status).toBe(200);
    expect((await guest().get(`/api/public/cafes/${A.cafe.slug}?date=bad&time=19:00`)).status).toBe(422);
  });
});

describe("booking without an account", () => {
  it("OTP → request → PENDING, with a private manage link; the café gets told", async () => {
    const slot = futureSlot(5, "13:00");
    const { res, json, phone } = await book({ tableNo: 1, ...slot, party: 3, name: "Kiran Hegde" });
    expect(res.status).toBe(201);
    expect(json).toMatchObject({ status: "PENDING", tableNumber: 1 });
    expect(json.token.length).toBeGreaterThan(20);
    const row = await adminDb.reservation.findUniqueOrThrow({ where: { id: json.id } });
    expect(row).toMatchObject({ cafeId: A.cafe.id, guestName: "Kiran Hegde", guestPhone: `+91${phone}`, partySize: 3, status: "PENDING" });
    expect(row.tokenHash).not.toContain(json.token); // only a hash is stored
    expect(row.endsAt.getTime() - row.startsAt.getTime()).toBe(90 * 60_000);
    expect(istParts(row.startsAt)).toMatchObject({ date: slot.date, time: "13:00" });
    expect(await adminDb.notification.count({ where: { cafeId: A.cafe.id, template: "reservation.new", channel: "EMAIL" } })).toBeGreaterThan(0);
    expect(await adminDb.notification.count({ where: { cafeId: A.cafe.id, template: "reservation.received", recipient: `+91${phone}` } })).toBe(1);
  });

  it("auto-confirm café confirms instantly", async () => {
    await owner.req("/api/v1/cafe", { method: "PATCH", json: { reservations: { enabled: true, autoConfirm: true, durationMin: 90, minLeadMin: 30, maxAdvanceDays: 30, maxPerPhone: 3 } } });
    const { json } = await book({ tableNo: 3, ...futureSlot(6, "12:00") });
    expect(json.status).toBe("CONFIRMED");
    await owner.req("/api/v1/cafe", { method: "PATCH", json: { reservations: { enabled: true, autoConfirm: false, durationMin: 90, minLeadMin: 30, maxAdvanceDays: 30, maxPerPhone: 3 } } });
  });

  it("needs the right OTP; a wrong one books nothing", async () => {
    const before = await adminDb.reservation.count({ where: { cafeId: A.cafe.id } });
    const { res, json } = await book({ tableNo: 1, ...futureSlot(7, "18:00"), code: "000001" });
    expect(res.status).toBe(400);
    expect(json.error.message).toMatch(/code is wrong/);
    expect(await adminDb.reservation.count({ where: { cafeId: A.cafe.id } })).toBe(before);
    const c = guest(); // no OTP requested at all
    const r = await c.post(`/api/public/cafes/${A.cafe.slug}/reservations`, { tableId: T(1).id, guestName: "No Otp", guestPhone: randomMobile(), partySize: 2, ...futureSlot(7, "18:00"), code: "123456" });
    expect(r.status).toBe(400);
  });

  it("a taken table is refused WITHOUT spending the guest's code", async () => {
    const slot = futureSlot(8, "19:30");
    expect((await book({ tableNo: 1, ...slot })).res.status).toBe(201);
    const c = guest(); const phone = randomMobile();
    const { devCode } = await (await c.post(`/api/public/cafes/${A.cafe.slug}/otp`, { phone })).json();
    const body = (tableNo: number) => ({ tableId: T(tableNo).id, guestName: "Second Guest", guestPhone: phone, partySize: 2, ...slot, code: devCode });
    const clash = await c.post(`/api/public/cafes/${A.cafe.slug}/reservations`, body(1));
    expect(clash.status).toBe(409);
    expect((await c.post(`/api/public/cafes/${A.cafe.slug}/reservations`, body(3))).status).toBe(201); // same code still valid on a free table
  });

  it("overlapping times clash, adjacent ones don't (90-minute holds)", async () => {
    const day = futureSlot(9).date;
    expect((await book({ tableNo: 2, date: day, time: "12:00" })).res.status).toBe(201);
    expect((await book({ tableNo: 2, date: day, time: "13:00" })).res.status).toBe(409);
    expect((await book({ tableNo: 2, date: day, time: "11:00" })).res.status).toBe(409);
    expect((await book({ tableNo: 2, date: day, time: "13:30" })).res.status).toBe(201); // starts exactly when the first ends
  });

  it("many guests racing for one table: exactly one wins", async () => {
    const slot = futureSlot(10, "20:00");
    const results = await Promise.all(Array.from({ length: 6 }, () => book({ tableNo: 3, ...slot })));
    expect(results.map((r) => r.res.status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
    const n = await adminDb.reservation.count({ where: { tableId: T(3).id, startsAt: { gte: new Date(Date.now()) }, status: "PENDING", guestName: "Meera Shetty" } });
    expect(n).toBeGreaterThanOrEqual(1);
  });

  it("the database itself refuses a double booking, whatever the app does", async () => {
    const slot = futureSlot(11, "15:00");
    const { json } = await book({ tableNo: 1, ...slot });
    const original = await adminDb.reservation.findUniqueOrThrow({ where: { id: json.id } });
    await expect(adminDb.reservation.create({ data: { cafeId: A.cafe.id, tableId: T(1).id, guestName: "Direct", guestPhone: "+919800000000", partySize: 1, startsAt: new Date(original.startsAt.getTime() + 600_000), endsAt: new Date(original.endsAt.getTime() + 600_000), tokenHash: `x${Date.now()}` } }))
      .rejects.toThrow(/no_double_booking|exclusion/i);
  });

  it("enforces seating capacity, opening hours, lead time and the booking window", async () => {
    const day = futureSlot(3).date;
    const bad = async (o: Parameters<typeof book>[0], msg: RegExp) => { const r = await book(o); expect(r.res.status, JSON.stringify(o)).toBe(400); expect(r.json.error.message).toMatch(msg); };
    await bad({ tableNo: 10, party: 3, date: day, time: "16:00" }, /seats 2/); // table 10 seats 2
    await bad({ date: day, time: "03:00" }, /isn't open/);
    await bad({ date: day, time: "19:10" }, /quarter hour/);
    await bad({ date: futureSlot(-1).date, time: "19:00" }, /already passed/);
    await bad({ date: futureSlot(45).date, time: "19:00" }, /further ahead/);
    await bad({ date: "2026-02-31", time: "19:00" }, /valid/);
  });

  it("validates guest details; throttles OTP per number", async () => {
    const c = guest(); const phone = randomMobile();
    const sent = await (await c.post(`/api/public/cafes/${A.cafe.slug}/otp`, { phone })).json();
    const base = { tableId: T(1).id, guestName: "Valid Name", guestPhone: phone, partySize: 2, ...futureSlot(12, "17:00"), code: sent.devCode };
    for (const bad of [{ guestName: "A" }, { guestPhone: "12345" }, { partySize: 0 }, { partySize: 31 }, { code: "12" }, { tableId: "nope" }, { note: "x".repeat(201) }]) {
      expect((await c.post(`/api/public/cafes/${A.cafe.slug}/reservations`, { ...base, ...bad })).status, JSON.stringify(bad)).toBe(422);
    }
    for (let i = 0; i < 2; i++) await c.post(`/api/public/cafes/${A.cafe.slug}/otp`, { phone });
    expect((await c.post(`/api/public/cafes/${A.cafe.slug}/otp`, { phone })).status).toBe(429);
    expect((await guest().post("/api/public/cafes/nope/otp", { phone: randomMobile() })).status).toBe(404);
  });

  it("limits how many open bookings one phone can hold", async () => {
    const phone = randomMobile();
    const day = futureSlot(13).date;
    // Three bookings already exist for this number (taken by staff, so no OTPs are spent)…
    for (const time of ["09:00", "11:00", "13:00"]) {
      expect((await owner.post("/api/v1/reservations", { tableId: T(1).id, guestName: "Repeat Guest", guestPhone: phone, partySize: 2, date: day, time })).status).toBe(201);
    }
    // …so a fourth online request from the same number is refused, and says why.
    const r = await book({ phone, tableNo: 1, date: day, time: "16:00" });
    expect(r.res.status).toBe(409);
    expect(r.json.error.message).toMatch(/already have 3/);
  });

  it("turning reservations off blocks new bookings", async () => {
    await owner.req("/api/v1/cafe", { method: "PATCH", json: { reservations: { enabled: false, autoConfirm: false, durationMin: 90, minLeadMin: 30, maxAdvanceDays: 30, maxPerPhone: 3 } } });
    const r = await book({ tableNo: 1, ...futureSlot(2, "10:00") });
    expect(r.res.status).toBe(400);
    expect(r.json.error.message).toMatch(/isn't taking online/);
    await owner.req("/api/v1/cafe", { method: "PATCH", json: { reservations: { enabled: true, autoConfirm: false, durationMin: 90, minLeadMin: 30, maxAdvanceDays: 30, maxPerPhone: 3 } } });
  });
});

describe("manage my booking (guest)", () => {
  it("view and cancel through the secret link; freed table can be booked again", async () => {
    const slot = futureSlot(14, "19:00");
    const { json } = await book({ tableNo: 3, ...slot, name: "Latha K" });
    const view = await guest().get(`/api/public/reservations/${json.token}`);
    expect(view.status).toBe(200);
    expect(await view.json()).toMatchObject({ status: "PENDING", guestName: "Latha K", table: { number: 3 }, cafe: { name: A.cafe.name } });
    expect((await guest().post(`/api/public/reservations/${json.token}/cancel`)).status).toBe(200);
    expect((await guest().post(`/api/public/reservations/${json.token}/cancel`)).status).toBe(409);
    expect((await (await guest().get(`/api/public/reservations/${json.token}`)).json()).status).toBe("CANCELLED");
    expect((await book({ tableNo: 3, ...slot })).res.status).toBe(201);
  });
  it("wrong or guessed tokens find nothing", async () => {
    for (const t of ["nope", "A".repeat(24), "../../etc"]) expect([404]).toContain((await guest().get(`/api/public/reservations/${encodeURIComponent(t)}`)).status);
    expect((await guest().post(`/api/public/reservations/${"B".repeat(24)}/cancel`)).status).toBe(404);
  });
});

describe("running reservations from the dashboard", () => {
  it("lists a day's bookings, then confirm → seat → complete", async () => {
    const slot = futureSlot(15, "14:00");
    const { json, phone } = await book({ tableNo: 1, ...slot, name: "Ravi Teja" });
    const day = (await (await owner.get(`/api/v1/reservations?date=${slot.date}`)).json()) as { id: string; status: string; time: string; guestName: string; actions: string[]; table: { number: number } }[];
    const row = day.find((r) => r.id === json.id)!;
    expect(row).toMatchObject({ guestName: "Ravi Teja", time: "14:00", status: "PENDING", table: { number: 1 } });
    expect(row.actions.sort()).toEqual(["cancel", "confirm", "decline"]);

    const act = (action: string, reason?: string) => owner.req(`/api/v1/reservations/${json.id}`, { method: "PATCH", json: { action, reason } });
    expect((await act("seat")).status).toBe(409); // can't seat before confirming
    expect((await act("confirm")).status).toBe(200);
    expect((await act("confirm")).status).toBe(409);
    expect((await (await guest().get(`/api/public/reservations/${json.token}`)).json()).status).toBe("CONFIRMED");
    expect(await adminDb.notification.count({ where: { cafeId: A.cafe.id, template: "reservation.confirm", recipient: `+91${phone}` } })).toBe(1);
    expect((await act("seat")).status).toBe(200);
    expect((await act("no_show")).status).toBe(409);
    expect((await act("complete")).status).toBe(200);
    expect((await act("cancel")).status).toBe(409);
  });

  it("decline needs a reason, tells the guest, frees the table", async () => {
    const slot = futureSlot(16, "14:00");
    const { json } = await book({ tableNo: 2, ...slot });
    const decline = (reason?: string) => owner.req(`/api/v1/reservations/${json.id}`, { method: "PATCH", json: { action: "decline", reason } });
    expect((await decline()).status).toBe(400);
    expect((await decline("We're fully booked for a private event.")).status).toBe(200);
    expect(await (await guest().get(`/api/public/reservations/${json.token}`)).json()).toMatchObject({ status: "DECLINED", declineReason: "We're fully booked for a private event." });
    expect((await book({ tableNo: 2, ...slot })).res.status).toBe(201);
  });

  it("staff can take a phone booking (auto-confirmed) that also blocks the table", async () => {
    const slot = futureSlot(17, "20:00");
    const r = await cashier.post("/api/v1/reservations", { tableId: T(1).id, guestName: "Walk-in Anil", guestPhone: "9876512345", partySize: 4, ...slot });
    expect(r.status).toBe(201);
    expect((await r.json()).status).toBe("CONFIRMED");
    expect((await book({ tableNo: 1, ...slot })).res.status).toBe(409);
    expect((await cashier.post("/api/v1/reservations", { tableId: T(1).id, guestName: "Dup", guestPhone: "9876512345", partySize: 2, ...slot })).status).toBe(409);
    expect((await cashier.post("/api/v1/reservations", { tableId: T(10).id, guestName: "Too Many", guestPhone: "9876512345", partySize: 5, ...futureSlot(17, "15:00") })).status).toBe(400);
  });

  it("kitchen staff can't see or touch reservations; another café can't either", async () => {
    const slot = futureSlot(18, "14:00");
    const { json } = await book({ tableNo: 1, ...slot });
    expect((await kitchen.get("/api/v1/reservations")).status).toBe(403);
    expect((await kitchen.req(`/api/v1/reservations/${json.id}`, { method: "PATCH", json: { action: "confirm" } })).status).toBe(403);
    expect((await otherOwner.req(`/api/v1/reservations/${json.id}`, { method: "PATCH", json: { action: "confirm" } })).status).toBe(404);
    const theirs = (await (await otherOwner.get(`/api/v1/reservations?date=${slot.date}`)).json()) as { id: string }[];
    expect(theirs.some((r) => r.id === json.id)).toBe(false);
    expect((await adminDb.reservation.findUniqueOrThrow({ where: { id: json.id } })).status).toBe("PENDING");
    expect((await owner.req("/api/v1/reservations/nope", { method: "PATCH", json: { action: "confirm" } })).status).toBe(404);
    expect((await owner.req(`/api/v1/reservations/${json.id}`, { method: "PATCH", json: { action: "explode" } })).status).toBe(422);
    expect((await new Client().get("/api/v1/reservations")).status).toBe(401);
  });

  it("staff can't book another café's table", async () => {
    const theirTable = (await (await otherOwner.post("/api/v1/tables", { number: 1 })).json()) as { id: string };
    const r = await owner.post("/api/v1/reservations", { tableId: theirTable.id, guestName: "Cross Tenant", guestPhone: "9876500000", partySize: 2, ...futureSlot(19, "19:00") });
    expect(r.status).toBe(400);
  });
});

describe("overview", () => {
  it("reports stats, upcoming bookings and a setup checklist", async () => {
    const o = await (await owner.get("/api/v1/overview")).json();
    expect(o.stats).toMatchObject({ tables: 4, tablesPlaced: 3, categories: 0, items: 0 }); // table 10 was added without a position
    expect(o.stats.pendingReservations).toBeGreaterThan(0);
    expect(o.upcoming.length).toBeGreaterThan(0);
    expect(o.checklist.find((c: { id: string }) => c.id === "floor").done).toBe(false);
    expect(o.checklist.find((c: { id: string }) => c.id === "menu").done).toBe(false);
    expect(o.progress).toBeGreaterThan(0);
    expect((await otherOwner.get("/api/v1/overview").then((r) => r.json())).stats.tables).toBe(1); // only its own
  });
});

describe("café profile", () => {
  it("owner edits profile & hours; changes show on the public page; manager can't", async () => {
    const hours = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, { closed: d === "mon", open: "09:00", close: "23:00" }]));
    const r = await owner.req("/api/v1/cafe", { method: "PATCH", json: { tagline: "Best filter coffee", cuisines: ["Coffee", "Tiffin"], phones: ["98450 12345"], openingHours: hours, social: { instagram: "@cafe" }, serviceChargePct: 5 } });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ tagline: "Best filter coffee", phones: ["+919845012345"], serviceChargePct: 5 });
    const p = await page();
    expect(p.cafe.tagline).toBe("Best filter coffee");
    expect(p.cafe.openingHours.mon.closed).toBe(true);
    const mgr = await login(A.manager.email);
    expect((await mgr.req("/api/v1/cafe", { method: "PATCH", json: { tagline: "hax" } })).status).toBe(403);
    expect((await mgr.get("/api/v1/cafe")).status).toBe(200);
  });
  it("rejects bad values and never lets a café change its status, slug or legal ids", async () => {
    for (const bad of [{ name: "A" }, { phones: ["123"] }, { cuisines: [] }, { openingHours: { mon: { closed: false, open: "25:00", close: "10:00" } } }, { serviceChargePct: 25 }, { logoKey: "http://evil/x.png" }, { social: { website: "javascript:alert(1)" } }]) {
      const r = await owner.req("/api/v1/cafe", { method: "PATCH", json: bad });
      expect([400, 422], JSON.stringify(bad)).toContain(r.status);
    }
    await owner.req("/api/v1/cafe", { method: "PATCH", json: { status: "SUSPENDED", slug: "hijack", fssai: "00000000000000", subscription: "x" } });
    const c = await adminDb.cafe.findUniqueOrThrow({ where: { id: A.cafe.id } });
    expect(c).toMatchObject({ status: "APPROVED", slug: A.cafe.slug });
    expect(c.fssai).not.toBe("00000000000000");
  });
  it("gallery: add, caption, cap at 12, delete; shown publicly; other café can't remove", async () => {
    const png = (await import("./client")).PNG;
    const { fileForm } = await import("./client");
    const keys: string[] = [];
    for (let i = 0; i < 3; i++) keys.push((await (await owner.req("/api/v1/uploads", { method: "POST", body: fileForm("gallery", png, "g.png", "image/png") })).json()).key);
    const first = await (await owner.post("/api/v1/cafe/photos", { key: keys[0], caption: "Our patio" })).json();
    await owner.post("/api/v1/cafe/photos", { key: keys[1] });
    expect((await page()).photos.map((p: { caption: string | null }) => p.caption)).toEqual(["Our patio", null]);
    expect((await owner.req(`/api/v1/cafe/photos/${first.id}`, { method: "PATCH", json: { caption: "Garden seating" } })).status).toBe(200);
    expect((await otherOwner.req(`/api/v1/cafe/photos/${first.id}`, { method: "DELETE" })).status).toBe(404);
    expect((await owner.post("/api/v1/cafe/photos", { key: "private/" + "a".repeat(32) + ".pdf" })).status).toBe(422);
    for (let i = 0; i < 10; i++) await owner.post("/api/v1/cafe/photos", { key: keys[2] });
    expect((await owner.post("/api/v1/cafe/photos", { key: keys[2] })).status).toBe(409);
    expect((await owner.req(`/api/v1/cafe/photos/${first.id}`, { method: "DELETE" })).status).toBe(200);
  });
});
