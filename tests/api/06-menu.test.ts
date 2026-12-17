import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminDb } from "@/server/db/client";
import { Client, PNG, fileForm } from "./client";
import { cleanup, createApprovedCafe, loginAll, login } from "./fixtures";

let A: Awaited<ReturnType<typeof createApprovedCafe>>, B: Awaited<ReturnType<typeof createApprovedCafe>>;
let owner: Client, manager: Client, cashier: Client, kitchen: Client, otherOwner: Client;
beforeAll(async () => {
  [A, B] = [await createApprovedCafe("menuA"), await createApprovedCafe("menuB")];
  [owner, manager, cashier, kitchen, otherOwner] = await loginAll(A.owner.email, A.manager.email, A.cashier.email, A.kitchen.email, B.owner.email);
});
afterAll(async () => { await cleanup([A.cafe.id, B.cafe.id]); });

const tree = async (c = owner) => (await c.get("/api/v1/menu")).json();
const mkCat = async (c = owner, name = "Hot Drinks") => (await (await c.post("/api/v1/menu/categories", { name })).json()) as { id: string; name: string };
const item = (categoryId: string, extra: object = {}) => ({ categoryId, name: "Filter Coffee", pricePaise: 4500, ...extra });

describe("categories", () => {
  it("create, validate, rename, hide", async () => {
    const r = await owner.post("/api/v1/menu/categories", { name: "  Tiffin  ", nameKn: "ಉಪಾಹಾರ" });
    expect(r.status).toBe(201);
    const cat = await r.json();
    expect(cat).toMatchObject({ name: "Tiffin", nameKn: "ಉಪಾಹಾರ", isActive: true, cafeId: A.cafe.id });
    expect((await owner.post("/api/v1/menu/categories", { name: "" })).status).toBe(422);
    expect((await owner.post("/api/v1/menu/categories", { name: "x".repeat(61) })).status).toBe(422);
    const p = await owner.req(`/api/v1/menu/categories/${cat.id}`, { method: "PATCH", json: { name: "South Tiffin", isActive: false } });
    expect(await p.json()).toMatchObject({ name: "South Tiffin", isActive: false });
  });

  it("a client-supplied cafeId is ignored — categories always land in the caller's café", async () => {
    const r = await owner.post("/api/v1/menu/categories", { name: "Sneaky", cafeId: B.cafe.id });
    expect((await r.json()).cafeId).toBe(A.cafe.id);
    expect((await tree(otherOwner)).categories.some((c: { name: string }) => c.name === "Sneaky")).toBe(false);
  });

  it("cannot be deleted while it still has items; can once empty", async () => {
    const cat = await mkCat(owner, "Temp");
    const it = await (await owner.post("/api/v1/menu/items", item(cat.id))).json();
    expect((await owner.req(`/api/v1/menu/categories/${cat.id}`, { method: "DELETE" })).status).toBe(409);
    await owner.req(`/api/v1/menu/items/${it.id}`, { method: "DELETE" });
    expect((await owner.req(`/api/v1/menu/categories/${cat.id}`, { method: "DELETE" })).status).toBe(200);
    expect((await tree()).categories.some((c: { id: string }) => c.id === cat.id)).toBe(false);
  });

  it("reorders", async () => {
    const [x, y, z] = [await mkCat(owner, "Rx"), await mkCat(owner, "Ry"), await mkCat(owner, "Rz")];
    expect((await owner.post("/api/v1/menu/reorder", { type: "category", ids: [z.id, x.id, y.id] })).status).toBe(200);
    const names = (await tree()).categories.map((c: { id: string }) => c.id).filter((i: string) => [x.id, y.id, z.id].includes(i));
    expect(names).toEqual([z.id, x.id, y.id]);
  });
});

describe("items", () => {
  it("creates an item with sizes and add-ons, stored per café", async () => {
    const cat = await mkCat(owner, "Coffee");
    const grp = await (await owner.post("/api/v1/menu/modifier-groups", { name: "Sugar", minSelect: 0, maxSelect: 1, modifiers: [{ name: "Less sugar" }, { name: "Extra shot", pricePaise: 2000 }] })).json();
    const r = await owner.post("/api/v1/menu/items", item(cat.id, {
      nameKn: "ಫಿಲ್ಟರ್ ಕಾಫಿ", diet: "VEG", taxBps: 500, prepMinutes: 5, tags: ["bestseller"], modifierGroupIds: [grp.id],
      variants: [{ name: "Regular", pricePaise: 4500, isDefault: true }, { name: "Large", pricePaise: 6500 }],
    }));
    expect(r.status).toBe(201);
    const t = (await tree()).categories.find((c: { id: string }) => c.id === cat.id);
    const it = t.items[0];
    expect(it).toMatchObject({ name: "Filter Coffee", pricePaise: 4500, tags: ["bestseller"], diet: "VEG", modifierGroupIds: [grp.id] });
    expect(it.variants.map((v: { name: string }) => v.name)).toEqual(["Regular", "Large"]);
    expect((await tree(otherOwner)).categories.flatMap((c: { items: unknown[] }) => c.items)).toHaveLength(0);
  });

  it("validates price, GST slab, diet, tags, sizes, stock", async () => {
    const cat = await mkCat(owner, "Validation");
    const bad = [
      { pricePaise: -1 }, { pricePaise: 1_000_001 }, { pricePaise: 45.5 }, { taxBps: 700 }, { diet: "VEGAN" }, { tags: ["nope"] }, { name: "" },
      { prepMinutes: 0 }, { imageKey: "../../etc/passwd" }, { imageKey: "private/" + "a".repeat(32) + ".pdf" }, { stockCount: -2 },
      { variants: [{ name: "A", pricePaise: 100 }, { name: "B", pricePaise: 200 }] }, // no default
      { variants: [{ name: "A", pricePaise: 100, isDefault: true }, { name: "B", pricePaise: 200, isDefault: true }] }, // two defaults
    ];
    for (const b of bad) expect((await owner.post("/api/v1/menu/items", item(cat.id, b))).status, JSON.stringify(b)).toBe(422);
    expect((await owner.post("/api/v1/menu/items", item("not-a-uuid"))).status).toBe(422);
  });

  it("refuses another café's category or add-on group", async () => {
    const theirs = await mkCat(otherOwner, "Theirs");
    expect((await owner.post("/api/v1/menu/items", item(theirs.id))).status).toBe(400);
    const mine = await mkCat(owner, "Mine");
    const g = await (await otherOwner.post("/api/v1/menu/modifier-groups", { name: "Theirs", modifiers: [{ name: "x" }] })).json();
    expect((await owner.post("/api/v1/menu/items", item(mine.id, { modifierGroupIds: [g.id] }))).status).toBe(400);
  });

  it("records price history; edits sizes in place", async () => {
    const cat = await mkCat(owner, "Edits");
    const it = await (await owner.post("/api/v1/menu/items", item(cat.id, { variants: [{ name: "S", pricePaise: 4000, isDefault: true }, { name: "L", pricePaise: 6000 }] }))).json();
    const before = (await tree()).categories.find((c: { id: string }) => c.id === cat.id).items[0].variants;
    const upd = await owner.req(`/api/v1/menu/items/${it.id}`, {
      method: "PATCH", json: { pricePaise: 5000, name: "Filter Kaapi", variants: [{ id: before[0].id, name: "Small", pricePaise: 4000, isDefault: true }, { name: "XL", pricePaise: 8000 }] },
    });
    expect(upd.status).toBe(200);
    const v = (await upd.json()).variants.map((x: { name: string }) => x.name);
    expect(v).toEqual(["Small", "XL"]);
    const hist = await adminDb.priceHistory.findMany({ where: { itemId: it.id } });
    expect(hist).toHaveLength(1);
    expect(hist[0]).toMatchObject({ oldPaise: 4500, newPaise: 5000, changedById: A.owner.id });
    expect((await owner.req(`/api/v1/menu/items/${it.id}`, { method: "PATCH", json: { variants: [{ id: before[1].id, name: "Ghost", pricePaise: 1, isDefault: true }] } })).status).toBe(400); // removed size's id no longer belongs here
  });

  it("soft-deletes (item disappears from the menu but history stays)", async () => {
    const cat = await mkCat(owner, "Del");
    const it = await (await owner.post("/api/v1/menu/items", item(cat.id))).json();
    expect((await owner.req(`/api/v1/menu/items/${it.id}`, { method: "DELETE" })).status).toBe(200);
    expect((await tree()).categories.find((c: { id: string }) => c.id === cat.id).items).toHaveLength(0);
    expect(await adminDb.menuItem.count({ where: { id: it.id } })).toBe(1);
    expect((await owner.req(`/api/v1/menu/items/${it.id}`, { method: "DELETE" })).status).toBe(404);
  });

  it("another café can neither read, edit nor delete it (404, not 403)", async () => {
    const cat = await mkCat(owner, "Private");
    const it = await (await owner.post("/api/v1/menu/items", item(cat.id))).json();
    expect((await otherOwner.req(`/api/v1/menu/items/${it.id}`, { method: "PATCH", json: { pricePaise: 1 } })).status).toBe(404);
    expect((await otherOwner.req(`/api/v1/menu/items/${it.id}`, { method: "DELETE" })).status).toBe(404);
    expect((await adminDb.menuItem.findUniqueOrThrow({ where: { id: it.id } })).pricePaise).toBe(4500);
    expect((await owner.req("/api/v1/menu/items/not-a-uuid", { method: "PATCH", json: {} })).status).toBe(404);
  });

  it("reorders items", async () => {
    const cat = await mkCat(owner, "Order");
    const ids: string[] = [];
    for (const n of ["a", "b", "c"]) ids.push((await (await owner.post("/api/v1/menu/items", item(cat.id, { name: n }))).json()).id);
    await owner.post("/api/v1/menu/reorder", { type: "item", ids: [ids[2], ids[0], ids[1]] });
    expect((await tree()).categories.find((c: { id: string }) => c.id === cat.id).items.map((i: { id: string }) => i.id)).toEqual([ids[2], ids[0], ids[1]]);
  });
});

describe("role permissions on the menu", () => {
  it("manager can fully manage; cashier & kitchen can only flip availability", async () => {
    const cat = await mkCat(manager, "Mgr");
    const it = await (await manager.post("/api/v1/menu/items", item(cat.id))).json();
    for (const staff of [cashier, kitchen]) {
      expect((await staff.get("/api/v1/menu")).status).toBe(200); // may read
      expect((await staff.post("/api/v1/menu/categories", { name: "no" })).status).toBe(403);
      expect((await staff.post("/api/v1/menu/items", item(cat.id))).status).toBe(403);
      expect((await staff.req(`/api/v1/menu/items/${it.id}`, { method: "DELETE" })).status).toBe(403);
      expect((await staff.req(`/api/v1/menu/items/${it.id}`, { method: "PATCH", json: { pricePaise: 1 } })).status).toBe(403);
      expect((await staff.req(`/api/v1/menu/items/${it.id}`, { method: "PATCH", json: { name: "hax" } })).status).toBe(403);
      expect((await staff.post("/api/v1/menu/modifier-groups", { name: "n", modifiers: [{ name: "x" }] })).status).toBe(403);
      expect((await staff.post("/api/v1/menu/reorder", { type: "item", ids: [it.id] })).status).toBe(403);
    }
    expect((await kitchen.req(`/api/v1/menu/items/${it.id}`, { method: "PATCH", json: { isAvailable: false } })).status).toBe(200);
    expect((await cashier.req(`/api/v1/menu/items/${it.id}`, { method: "PATCH", json: { stockCount: 0 } })).status).toBe(200);
    expect((await adminDb.menuItem.findUniqueOrThrow({ where: { id: it.id } })).isAvailable).toBe(false);
  });

  it("anonymous requests are refused", async () => {
    expect((await new Client().get("/api/v1/menu")).status).toBe(401);
    expect((await new Client().post("/api/v1/menu/items", {})).status).toBe(401);
  });
});

describe("add-on groups", () => {
  it("create → replace options → attach → delete", async () => {
    const g = await (await owner.post("/api/v1/menu/modifier-groups", { name: "Toppings", maxSelect: 3, modifiers: [{ name: "Cheese", pricePaise: 3000 }, { name: "Butter", pricePaise: 2000 }] })).json();
    expect(g.modifiers).toHaveLength(2);
    expect((await owner.post("/api/v1/menu/modifier-groups", { name: "Bad", minSelect: 3, maxSelect: 1, modifiers: [{ name: "x" }] })).status).toBe(422);
    expect((await owner.post("/api/v1/menu/modifier-groups", { name: "Empty", modifiers: [] })).status).toBe(422);
    const put = await owner.req(`/api/v1/menu/modifier-groups/${g.id}`, { method: "PUT", json: { name: "Toppings+", maxSelect: 2, modifiers: [{ name: "Jam", pricePaise: 1000 }] } });
    expect((await put.json()).modifiers.map((m: { name: string }) => m.name)).toEqual(["Jam"]);
    expect((await otherOwner.req(`/api/v1/menu/modifier-groups/${g.id}`, { method: "PUT", json: { name: "x", modifiers: [{ name: "x" }] } })).status).toBe(404);
    expect((await otherOwner.req(`/api/v1/menu/modifier-groups/${g.id}`, { method: "DELETE" })).status).toBe(404);
    expect((await owner.req(`/api/v1/menu/modifier-groups/${g.id}`, { method: "DELETE" })).status).toBe(200);
  });
});

describe("image uploads (signed-in)", () => {
  const up = (c: Client, kind: string, data: Buffer, type = "image/png") => c.req("/api/v1/uploads", { method: "POST", body: fileForm(kind, data, "x.png", type) });
  it("owner uploads an item photo and attaches it; it is publicly served", async () => {
    const r = await up(owner, "item", PNG);
    expect(r.status).toBe(201);
    const { key } = await r.json();
    expect(key).toMatch(/^public\/[a-f0-9]{32}\.png$/);
    const cat = await mkCat(owner, "Photos");
    const it = await (await owner.post("/api/v1/menu/items", item(cat.id, { imageKey: key }))).json();
    const shown = (await tree()).categories.find((c: { id: string }) => c.id === cat.id).items.find((i: { id: string }) => i.id === it.id);
    expect(shown.image).toBe(`/api/files/${key}`);
    expect((await new Client().get(shown.image)).status).toBe(200);
  });
  it("rejects scripts/SVG/PDF, bad kinds and the wrong permission", async () => {
    expect((await up(owner, "item", Buffer.from("<svg onload=alert(1)>"), "image/svg+xml")).status).toBe(400);
    expect((await up(owner, "document", PNG)).status).toBe(422);
    expect((await up(kitchen, "item", PNG)).status).toBe(403);
    expect((await up(manager, "gallery", PNG)).status).toBe(403); // managers can't change the café's public look
    expect((await up(new Client(), "item", PNG)).status).toBe(401);
  });
});
