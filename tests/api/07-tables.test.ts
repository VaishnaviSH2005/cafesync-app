import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminDb } from "@/server/db/client";
import { Client } from "./client";
import { cleanup, createApprovedCafe, loginAll, futureSlot, login } from "./fixtures";

let A: Awaited<ReturnType<typeof createApprovedCafe>>, B: Awaited<ReturnType<typeof createApprovedCafe>>;
let owner: Client, manager: Client, cashier: Client, kitchen: Client, otherOwner: Client;
beforeAll(async () => {
  [A, B] = [await createApprovedCafe("tabA"), await createApprovedCafe("tabB")];
  [owner, manager, cashier, kitchen, otherOwner] = await loginAll(A.owner.email, A.manager.email, A.cashier.email, A.kitchen.email, B.owner.email);
});
afterAll(async () => { await cleanup([A.cafe.id, B.cafe.id]); });

const list = async (c = owner) => (await c.get("/api/v1/tables")).json() as Promise<{ zones: { id: string; name: string }[]; tables: Array<{ id: string; number: number; capacity: number; posX: number | null; posY: number | null; token: string; zoneId: string | null; shape: string }> }>;

describe("creating tables", () => {
  it("bulk-creates numbered tables, auto-placed on the floor plan with unique QR tokens", async () => {
    const r = await owner.post("/api/v1/tables/bulk", { count: 6, capacity: 4 });
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ created: 6, from: 1, to: 6 });
    const { tables } = await list();
    expect(tables.map((t) => t.number)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(tables.every((t) => t.posX != null && t.posY != null && t.posX >= 0 && t.posX <= 100)).toBe(true);
    expect(new Set(tables.map((t) => t.token)).size).toBe(6);
    expect(tables.every((t) => t.token.length >= 20)).toBe(true); // unguessable
    // A second batch continues the numbering.
    expect(await (await owner.post("/api/v1/tables/bulk", { count: 2, capacity: 2, shape: "ROUND" })).json()).toEqual({ created: 2, from: 7, to: 8 });
  });

  it("creates one table, rejects duplicates and nonsense", async () => {
    expect((await owner.post("/api/v1/tables", { number: 20, capacity: 6, shape: "RECT", label: "Window" })).status).toBe(201);
    const dup = await owner.post("/api/v1/tables", { number: 20 });
    expect(dup.status).toBe(409);
    expect((await dup.json()).error.message).toMatch(/already exists/);
    for (const bad of [{ number: 0 }, { number: 1000 }, { number: 21, capacity: 0 }, { number: 21, capacity: 31 }, { number: 21, shape: "TRIANGLE" }, { number: 21, posX: 101 }, { number: 21, rotation: 400 }]) {
      expect((await owner.post("/api/v1/tables", bad)).status, JSON.stringify(bad)).toBe(422);
    }
    expect((await owner.post("/api/v1/tables/bulk", { count: 0 })).status).toBe(422);
    expect((await owner.post("/api/v1/tables/bulk", { count: 61 })).status).toBe(422);
  });

  it("two cafés can each have a Table 1 (numbers are per café)", async () => {
    expect((await otherOwner.post("/api/v1/tables", { number: 1 })).status).toBe(201);
    expect((await list(otherOwner)).tables).toHaveLength(1);
  });
});

describe("zones & editing", () => {
  it("zones: create, duplicate (case-insensitive), rename, delete frees its tables", async () => {
    const z = await (await owner.post("/api/v1/zones", { name: "Garden" })).json();
    expect((await owner.post("/api/v1/zones", { name: "garden" })).status).toBe(409);
    expect((await owner.post("/api/v1/zones", { name: "" })).status).toBe(422);
    const t = (await list()).tables[0];
    expect((await owner.req(`/api/v1/tables/${t.id}`, { method: "PATCH", json: { zoneId: z.id, capacity: 8, label: "By the fountain" } })).status).toBe(200);
    expect((await list()).tables.find((x) => x.id === t.id)).toMatchObject({ zoneId: z.id, capacity: 8 });
    expect((await owner.req(`/api/v1/zones/${z.id}`, { method: "PATCH", json: { name: "Courtyard" } })).status).toBe(200);
    expect((await owner.req(`/api/v1/zones/${z.id}`, { method: "DELETE" })).status).toBe(200);
    expect((await list()).tables.find((x) => x.id === t.id)!.zoneId).toBeNull();
  });

  it("cannot assign another café's zone", async () => {
    const theirZone = await (await otherOwner.post("/api/v1/zones", { name: "Theirs" })).json();
    const t = (await list()).tables[0];
    expect((await owner.req(`/api/v1/tables/${t.id}`, { method: "PATCH", json: { zoneId: theirZone.id } })).status).toBe(400);
    expect((await owner.req(`/api/v1/zones/${theirZone.id}`, { method: "PATCH", json: { name: "Mine now" } })).status).toBe(404);
  });

  it("renumbering onto an existing number is a 409", async () => {
    const [t1, t2] = (await list()).tables;
    expect((await owner.req(`/api/v1/tables/${t2.id}`, { method: "PATCH", json: { number: t1.number } })).status).toBe(409);
  });

  it("another café can't touch these tables", async () => {
    const t = (await list()).tables[0];
    expect((await otherOwner.req(`/api/v1/tables/${t.id}`, { method: "PATCH", json: { capacity: 1 } })).status).toBe(404);
    expect((await otherOwner.req(`/api/v1/tables/${t.id}`, { method: "DELETE" })).status).toBe(404);
    expect((await otherOwner.post(`/api/v1/tables/${t.id}/token`)).status).toBe(404);
    expect((await otherOwner.get(`/api/v1/tables/${t.id}/qr`)).status).toBe(404);
  });
});

describe("floor-plan layout", () => {
  it("saves positions, shapes and rotation in one call", async () => {
    const { tables } = await list();
    const moves = tables.slice(0, 3).map((t, i) => ({ id: t.id, posX: 10 + i * 30, posY: 55, shape: "ROUND", rotation: 45 }));
    expect(await (await owner.req("/api/v1/tables/layout", { method: "PUT", json: { tables: moves } })).json()).toEqual({ saved: 3 });
    const after = (await list()).tables;
    expect(after.find((t) => t.id === moves[1].id)).toMatchObject({ posX: 40, posY: 55, shape: "ROUND" });
  });
  it("can unplace a table, rejects out-of-range, ignores other cafés' ids", async () => {
    const t = (await list()).tables[0];
    expect((await owner.req("/api/v1/tables/layout", { method: "PUT", json: { tables: [{ id: t.id, posX: null, posY: null }] } })).status).toBe(200);
    expect((await list()).tables[0].posX).toBeNull();
    expect((await owner.req("/api/v1/tables/layout", { method: "PUT", json: { tables: [{ id: t.id, posX: 120, posY: 5 }] } })).status).toBe(422);
    const theirs = (await list(otherOwner)).tables[0];
    await owner.req("/api/v1/tables/layout", { method: "PUT", json: { tables: [{ id: theirs.id, posX: 1, posY: 1 }] } });
    expect((await list(otherOwner)).tables[0].posX).not.toBe(1);
  });
});

describe("QR codes", () => {
  it("SVG and PNG are real images that encode the table's link", async () => {
    const t = (await list()).tables[0];
    const svg = await owner.get(`/api/v1/tables/${t.id}/qr`);
    expect(svg.status).toBe(200);
    expect(svg.headers.get("content-type")).toBe("image/svg+xml");
    expect(await svg.text()).toMatch(/^<\?xml|^<svg/);
    const png = await owner.get(`/api/v1/tables/${t.id}/qr?format=png&download=1`);
    expect(png.headers.get("content-type")).toBe("image/png");
    expect(png.headers.get("content-disposition")).toContain(`table-${t.number}-qr.png`);
    const bytes = Buffer.from(await png.arrayBuffer());
    expect(bytes.subarray(1, 4).toString()).toBe("PNG");
    expect(bytes.length).toBeGreaterThan(1000);
  });

  it("decodes to <app>/t/<token>", async () => {
    const t = (await list()).tables[0];
    const png = Buffer.from(await (await owner.get(`/api/v1/tables/${t.id}/qr?format=png`)).arrayBuffer());
    const { PNG: P } = await import("pngjs");
    const jsQR = (await import("jsqr")).default;
    const img = P.sync.read(png);
    const decoded = jsQR(new Uint8ClampedArray(img.data), img.width, img.height);
    expect(decoded?.data).toMatch(new RegExp(`/t/${t.token}$`));
  });

  it("regenerating the token kills the old QR and gives a new one", async () => {
    const t = (await list()).tables[1];
    expect((await new Client().get(`/api/public/tables/${t.token}`)).status).toBe(200);
    const r = await (await owner.post(`/api/v1/tables/${t.id}/token`)).json();
    expect(r.token).not.toBe(t.token);
    expect((await new Client().get(`/api/public/tables/${t.token}`)).status).toBe(404);
    expect((await new Client().get(`/api/public/tables/${r.token}`)).status).toBe(200);
  });

  it("public scan returns the café, the table and the menu — and nothing private", async () => {
    const cat = await (await owner.post("/api/v1/menu/categories", { name: "Scan" })).json();
    await owner.post("/api/v1/menu/items", { categoryId: cat.id, name: "Masala Dosa", pricePaise: 9000 });
    const t = (await list()).tables[2];
    const r = await new Client().get(`/api/public/tables/${t.token}`);
    const body = await r.json();
    expect(body.table.number).toBe(t.number);
    expect(body.cafe.name).toBe(A.cafe.name);
    expect(body.menu.flatMap((c: { items: { name: string }[] }) => c.items.map((i) => i.name))).toContain("Masala Dosa");
    const raw = JSON.stringify(body);
    for (const secret of ["passwordHash", "fssai", "gstin", "email", A.owner.email, "cafeId", "token"]) expect(raw).not.toContain(secret);
    expect((await new Client().get("/api/public/tables/" + "x".repeat(22))).status).toBe(404);
  });
});

describe("deleting a table", () => {
  it("soft-deletes: number is reusable and the QR stops working", async () => {
    const created = await (await owner.post("/api/v1/tables", { number: 77 })).json();
    expect((await owner.req(`/api/v1/tables/${created.id}`, { method: "DELETE" })).status).toBe(200);
    expect((await new Client().get(`/api/public/tables/${created.token}`)).status).toBe(404);
    expect((await owner.post("/api/v1/tables", { number: 77 })).status).toBe(201);
  });
  it("is blocked while a booking is upcoming", async () => {
    const t = await (await owner.post("/api/v1/tables", { number: 78, capacity: 4 })).json();
    const slot = futureSlot(3, "13:00");
    const b = await owner.post("/api/v1/reservations", { tableId: t.id, guestName: "Asha Rao", guestPhone: "9811122233", partySize: 2, ...slot });
    expect(b.status).toBe(201);
    const del = await owner.req(`/api/v1/tables/${t.id}`, { method: "DELETE" });
    expect(del.status).toBe(409);
    expect((await del.json()).error.message).toMatch(/upcoming reservation/);

  });
});

describe("permissions", () => {
  it("owner & manager manage tables; cashier/kitchen may only look", async () => {
    expect((await manager.post("/api/v1/tables", { number: 90 })).status).toBe(201);
    expect((await cashier.get("/api/v1/tables")).status).toBe(200);
    expect((await kitchen.get("/api/v1/tables")).status).toBe(200);
    const t = (await list()).tables[0];
    for (const c of [cashier, kitchen]) {
      expect((await c.post("/api/v1/tables", { number: 91 })).status).toBe(403);
      expect((await c.post("/api/v1/tables/bulk", { count: 1 })).status).toBe(403);
      expect((await c.req(`/api/v1/tables/${t.id}`, { method: "PATCH", json: { capacity: 2 } })).status).toBe(403);
      expect((await c.req("/api/v1/tables/layout", { method: "PUT", json: { tables: [{ id: t.id, posX: 1, posY: 1 }] } })).status).toBe(403);
      expect((await c.get(`/api/v1/tables/${t.id}/qr`)).status).toBe(403);
      expect((await c.post("/api/v1/zones", { name: "x" })).status).toBe(403);
    }
    expect((await new Client().get("/api/v1/tables")).status).toBe(401);
  });
});
