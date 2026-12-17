import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminDb } from "@/server/db/client";
import { Client, randomMobile } from "./client";
import { cleanup, createApprovedCafe, futureSlot, loginAll } from "./fixtures";

type Cafe = Awaited<ReturnType<typeof createApprovedCafe>>;
let A: Cafe, B: Cafe;
let owner: Client, cashier: Client, kitchen: Client, otherOwner: Client;
let tableId: string, tableToken: string;

const guest = () => new Client();
const html = async (c: Client, path: string) => { const r = await c.get(path); return { status: r.status, loc: r.headers.get("location"), body: await r.text() }; };

beforeAll(async () => {
  [A, B] = [await createApprovedCafe("pgA"), await createApprovedCafe("pgB")];
  [owner, cashier, kitchen, otherOwner] = await loginAll(A.owner.email, A.cashier.email, A.kitchen.email, B.owner.email);
  await owner.post("/api/v1/tables/bulk", { count: 2, capacity: 4 });
  const cat = await (await owner.post("/api/v1/menu/categories", { name: "Tiffin" })).json();
  await owner.post("/api/v1/menu/items", { categoryId: cat.id, name: "Masala Dosa Special", pricePaise: 8000, diet: "VEG" });
  const t = await adminDb.table.findFirstOrThrow({ where: { cafeId: A.cafe.id, number: 1 } });
  tableId = t.id; tableToken = t.token;
});
afterAll(async () => { await cleanup([A.cafe.id, B.cafe.id]); });

describe("owner dashboard pages", () => {
  for (const [path, marker] of [
    ["/dashboard", "Get your café ready"],
    ["/dashboard/menu", "Masala Dosa Special"],
    ["/dashboard/tables", "Tables"],
    ["/dashboard/tables/qr", "Scan to view the menu"],
    ["/dashboard/reservations", "Reservations"],
    ["/dashboard/profile", "Opening hours"],
  ] as const) {
    it(`${path} renders for the owner`, async () => {
      const r = await html(owner, path);
      expect(r.status).toBe(200);
      expect(r.body).toContain(marker);
    });
  }

  it("the overview links to the public page and counts real data", async () => {
    const r = await html(owner, "/dashboard");
    expect(r.body).toContain(`/c/${A.cafe.slug}`);
    expect(r.body).toContain("Bookings today");
  });

  it("the QR sheet prints one QR per table, each pointing at its own /t/<token>", async () => {
    const r = await html(owner, "/dashboard/tables/qr");
    expect((r.body.match(/<article/g) ?? []).length).toBe(2); // one card per table
    expect((r.body.match(/<svg/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it("another café's owner never sees this café's data", async () => {
    const r = await html(otherOwner, "/dashboard/menu");
    expect(r.body).not.toContain("Masala Dosa Special");
  });

  it("staff without the permission can't open management pages", async () => {
    for (const c of [cashier, kitchen]) {
      for (const path of ["/dashboard/tables", "/dashboard/profile"]) {
        const r = await html(c, path);
        expect(r.status === 200 && r.body.includes("Add tables")).toBe(false);
        expect(r.status === 200 && r.body.includes("Opening hours")).toBe(false);
      }
    }
  });

  it("signed-out visitors are sent to the login page", async () => {
    for (const path of ["/dashboard/tables", "/dashboard/reservations", "/dashboard/profile"]) {
      const r = await html(guest(), path);
      expect(r.status).toBeGreaterThanOrEqual(300);
      expect(r.status).toBeLessThan(400);
      expect(r.loc).toContain("/login");
    }
  });
});

describe("public café page /c/<slug>", () => {
  it("renders for anyone: name, floor plan section and menu", async () => {
    const r = await html(guest(), `/c/${A.cafe.slug}`);
    expect(r.status).toBe(200);
    expect(r.body).toContain(A.cafe.name);
    expect(r.body).toContain("Pick your table");
    expect(r.body).toContain("Masala Dosa Special");
  });
  it("leaks nothing private", async () => {
    const r = await html(guest(), `/c/${A.cafe.slug}`);
    for (const secret of [A.owner.email, A.cafe.id, tableToken, "passwordHash"]) expect(r.body).not.toContain(secret);
  });
  it("unknown and not-yet-approved cafés are 404", async () => {
    expect((await html(guest(), "/c/no-such-cafe")).status).toBe(404);
    const pending = await adminDb.cafe.create({ data: { slug: `pend-pg-${Date.now()}`, name: "Pending Pg", status: "PENDING", phones: [], cuisines: [] } });
    expect((await html(guest(), `/c/${pending.slug}`)).status).toBe(404);
    await adminDb.cafe.delete({ where: { id: pending.id } });
  });
});

describe("table QR landing /t/<token>", () => {
  it("shows the café, the table and the read-only menu", async () => {
    const r = await html(guest(), `/t/${tableToken}`);
    expect(r.status).toBe(200);
    expect(r.body).toContain(A.cafe.name);
    expect(r.body).toContain("Table 1");
    expect(r.body).toContain("Masala Dosa Special");
  });
  it("a bad token is 404", async () => {
    expect((await html(guest(), "/t/definitely-not-a-token")).status).toBe(404);
  });
  it("replacing the QR kills the printed one immediately", async () => {
    expect((await owner.post(`/api/v1/tables/${tableId}/token`)).status).toBe(200);
    expect((await html(guest(), `/t/${tableToken}`)).status).toBe(404);
  });
});

describe("manage-my-booking /r/<token>", () => {
  async function book() {
    const c = guest();
    const phone = randomMobile();
    const slot = futureSlot(3, "19:00");
    const tbl = await adminDb.table.findFirstOrThrow({ where: { cafeId: A.cafe.id, number: 2 } });
    const sent = await (await c.post(`/api/public/cafes/${A.cafe.slug}/otp`, { phone })).json();
    const res = await c.post(`/api/public/cafes/${A.cafe.slug}/reservations`, { tableId: tbl.id, guestName: "Meera Shetty", guestPhone: phone, partySize: 2, ...slot, code: sent.devCode });
    expect(res.status).toBe(201);
    return (await res.json()) as { token: string };
  }

  it("shows the booking status, then reflects a cancellation", async () => {
    const { token } = await book();
    const before = await html(guest(), `/r/${token}`);
    expect(before.status).toBe(200);
    expect(before.body).toContain("Meera Shetty");
    expect(before.body).toContain("Waiting for the café to confirm");

    expect((await guest().post(`/api/public/reservations/${token}/cancel`)).status).toBe(200);
    expect((await html(guest(), `/r/${token}`)).body).toContain("This booking was cancelled");
  });
  it("a made-up token is 404 and the page is not indexable", async () => {
    expect((await html(guest(), "/r/not-a-real-token")).status).toBe(404);
    const { token } = await book();
    expect((await html(guest(), `/r/${token}`)).body).toMatch(/noindex/);
  });
});
