import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminDb } from "@/server/db/client";
import { Client } from "./client";
import { adminClient, cleanup, createApprovedCafe, PASSWORD, registerCafe } from "./fixtures";

const created: string[] = [];
let admin: Client;
beforeAll(async () => { admin = await adminClient(); });
afterAll(async () => { await cleanup(created); });

const post = (c: Client, id: string, action: string, body?: unknown) => c.post(`/api/admin/cafes/${id}/${action}`, body);
const status = async (id: string) => (await adminDb.cafe.findUniqueOrThrow({ where: { id } })).status;

describe("stats & listing", () => {
  it("GET /api/admin/stats returns platform numbers", async () => {
    const r = await admin.get("/api/admin/stats");
    expect(r.status).toBe(200);
    const s = await r.json();
    expect(s).toMatchObject({ total: expect.any(Number), activeSubs: expect.any(Number), revenuePaise: expect.any(Number), ordersToday: expect.any(Number) });
    expect(s.counts).toHaveProperty("PENDING");
    expect(s.growth).toHaveLength(8);
  });

  it("GET /api/admin/cafes: search, filter, sort, paginate", async () => {
    const tag = `Zq${Date.now().toString(36)}`;
    const regs = [];
    for (let i = 0; i < 3; i++) { const r = await registerCafe({ name: `${tag} Café ${String.fromCharCode(65 + i)}` }); regs.push(r); created.push(r.cafeId); }
    const list = async (qs: string) => (await (await admin.get(`/api/admin/cafes?${qs}`)).json());

    const byName = await list(`q=${tag}&sort=name&dir=asc`);
    expect(byName.total).toBe(3);
    expect(byName.rows.map((r: { name: string }) => r.name)).toEqual([`${tag} Café A`, `${tag} Café B`, `${tag} Café C`]);
    expect((await list(`q=${tag}&sort=name&dir=desc`)).rows[0].name).toBe(`${tag} Café C`);

    const p1 = await list(`q=${tag}&pageSize=5&page=1`);
    expect(p1.pages).toBe(1);
    expect((await list(`q=${tag}&status=APPROVED`)).total).toBe(0);
    expect((await list(`q=${tag}&status=PENDING`)).total).toBe(3);
    expect((await list(`q=${tag}&city=Mysuru`)).total).toBe(0);
    expect((await list(`q=${regs[0].phone}`)).total).toBe(1); // by owner phone
    expect((await list(`q=${regs[1].body.ownerName.split(" ")[1]}`)).total).toBeGreaterThanOrEqual(1); // by owner name
    expect((await list(`q=%27%3B%20DROP%20TABLE%20%22Cafe%22%3B--`)).total).toBe(0); // injection attempt is just text
    expect((await list(`page=999&q=${tag}`)).page).toBe(1); // out-of-range page clamps
  });

  it("rejects bad query params with 422", async () => {
    for (const qs of ["status=BOGUS", "sort=passwordHash", "page=0", "pageSize=1000", "dir=sideways"]) {
      expect((await admin.get(`/api/admin/cafes?${qs}`)).status, qs).toBe(422);
    }
  });

  it("GET /api/admin/cafes/:id returns details with SIGNED document links and no storage keys / password hashes", async () => {
    const reg = await registerCafe(); created.push(reg.cafeId);
    const r = await admin.get(`/api/admin/cafes/${reg.cafeId}`);
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d.cafe.name).toBe(reg.body.name);
    expect(d.cafe.users[0].email).toBe(reg.email);
    const raw = JSON.stringify(d);
    expect(raw).not.toContain("passwordHash");
    expect(raw).not.toContain("argon2");
    expect(raw).not.toContain("storageKey");
    expect(d.cafe.documents).toHaveLength(2);
    for (const doc of d.cafe.documents) {
      const f = await new Client().get(doc.url); // anyone holding the short-lived link can open it…
      expect(f.status).toBe(200);
      expect((await new Client().get(doc.url.split("?")[0])).status).toBe(403); // …but the bare URL is useless
    }
  });

  it("flags a café that reuses another café's FSSAI/PAN/phone", async () => {
    const digits = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join("");
    const unique = { fssai: digits(14), pan: `QWERT${digits(4)}Z`, gstin: "" };
    const first = await registerCafe(unique); created.push(first.cafeId);
    const dup = await registerCafe(unique); created.push(dup.cafeId);
    const d = await (await admin.get(`/api/admin/cafes/${dup.cafeId}`)).json();
    expect(d.duplicates.map((x: { field: string }) => x.field).sort()).toEqual(["FSSAI", "PAN"].sort());
    const html = await (await admin.get(`/admin/cafes/${dup.cafeId}`)).text();
    expect(html).toContain("already used by another café");
    expect(html).toContain(first.body.name);
  });

  it("unknown / malformed ids → 404", async () => {
    expect((await admin.get("/api/admin/cafes/not-a-uuid")).status).toBe(404);
    expect((await admin.get("/api/admin/cafes/01a24c02-0000-7000-8000-000000000000")).status).toBe(404);
    expect((await post(admin, "01a24c02-0000-7000-8000-000000000000", "approve")).status).toBe(404);
    expect((await post(admin, "not-a-uuid", "approve")).status).toBe(404);
  });
});

describe("approval workflow", () => {
  it("PENDING → APPROVED: grants a trial, audits, notifies by email + SMS, and the owner is live", async () => {
    const reg = await registerCafe(); created.push(reg.cafeId);
    const r = await post(admin, reg.cafeId, "approve");
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ id: reg.cafeId, status: "APPROVED" });

    const cafe = await adminDb.cafe.findUniqueOrThrow({ where: { id: reg.cafeId }, include: { subscriptions: { include: { plan: true } } } });
    expect(cafe.approvedAt).not.toBeNull();
    expect(cafe.statusReason).toBeNull();
    expect(cafe.subscriptions).toHaveLength(1);
    expect(cafe.subscriptions[0]).toMatchObject({ status: "TRIALING" });
    expect(cafe.subscriptions[0].plan.code).toBe("TRIAL");
    expect(cafe.subscriptions[0].expiresAt.getTime()).toBeGreaterThan(Date.now() + 13 * 86_400_000);

    const audit = await adminDb.auditLog.findFirstOrThrow({ where: { cafeId: reg.cafeId, action: "cafe.approve" } });
    expect(audit).toMatchObject({ actorRole: "SUPER_ADMIN", entity: "Cafe", entityId: reg.cafeId });
    expect(audit.meta).toMatchObject({ from: "PENDING", to: "APPROVED" });
    const sent = await adminDb.notification.findMany({ where: { cafeId: reg.cafeId, template: "cafe.approved" } });
    expect(sent.map((n) => n.channel).sort()).toEqual(["EMAIL", "SMS"]);
    expect(sent.every((n) => n.status === "SENT")).toBe(true);

    const owner = new Client(); await owner.login(reg.email, PASSWORD);
    expect((await owner.me()).body.cafeStatus).toBe("APPROVED");
  });

  it("an already-open owner session sees the approval immediately", async () => {
    const reg = await registerCafe(); created.push(reg.cafeId);
    const owner = new Client(); await owner.login(reg.email, PASSWORD);
    expect((await owner.me()).body.cafeStatus).toBe("PENDING");
    await post(admin, reg.cafeId, "approve");
    await new Promise((r) => setTimeout(r, 5200));
    expect((await owner.me()).body.cafeStatus).toBe("APPROVED");
  });

  it("PENDING → REJECTED needs a real reason; the reason reaches the owner", async () => {
    const reg = await registerCafe(); created.push(reg.cafeId);
    expect((await post(admin, reg.cafeId, "reject")).status).toBe(400); // no reason
    expect((await post(admin, reg.cafeId, "reject", { reason: "no" })).status).toBe(422); // too short
    expect(await status(reg.cafeId)).toBe("PENDING");

    const why = "FSSAI certificate is blurry, please upload a clear scan.";
    expect((await post(admin, reg.cafeId, "reject", { reason: why })).status).toBe(200);
    const cafe = await adminDb.cafe.findUniqueOrThrow({ where: { id: reg.cafeId } });
    expect(cafe).toMatchObject({ status: "REJECTED", statusReason: why });
    const msg = await adminDb.notification.findFirstOrThrow({ where: { cafeId: reg.cafeId, template: "cafe.rejected", channel: "EMAIL" } });
    expect(JSON.stringify(msg.payload)).toContain(why);
    const owner = new Client(); await owner.login(reg.email, PASSWORD); // rejected owners may sign in to fix & resubmit
    expect((await owner.me()).body.cafeStatus).toBe("REJECTED");
    expect(await (await owner.get("/dashboard")).text()).toContain("blurry");
  });

  it("enforces the state machine (409 on illegal transitions)", async () => {
    const reg = await registerCafe(); created.push(reg.cafeId);
    expect((await post(admin, reg.cafeId, "suspend", { reason: "not yet approved" })).status).toBe(409);
    expect((await post(admin, reg.cafeId, "reactivate")).status).toBe(409);
    await post(admin, reg.cafeId, "approve");
    expect((await post(admin, reg.cafeId, "approve")).status).toBe(409); // already approved
    expect((await post(admin, reg.cafeId, "reject", { reason: "changed my mind" })).status).toBe(409);
    expect((await post(admin, reg.cafeId, "reactivate")).status).toBe(409);
    expect((await post(admin, reg.cafeId, "bogus-action")).status).toBe(404);
    expect(await status(reg.cafeId)).toBe("APPROVED");
  });

  it("two admins clicking approve at the same instant: exactly one wins", async () => {
    const reg = await registerCafe(); created.push(reg.cafeId);
    const admin2 = await adminClient();
    const results = await Promise.all([post(admin, reg.cafeId, "approve"), post(admin2, reg.cafeId, "approve"), post(admin, reg.cafeId, "approve")]);
    const codes = results.map((r) => r.status).sort();
    expect(codes).toEqual([200, 409, 409]);
    expect(await adminDb.subscription.count({ where: { cafeId: reg.cafeId } })).toBe(1);
    expect(await adminDb.auditLog.count({ where: { cafeId: reg.cafeId, action: "cafe.approve" } })).toBe(1);
  });

  it("SUSPEND instantly locks the café out: sessions die, login fails, then REACTIVATE restores it", async () => {
    const T = await createApprovedCafe("susp"); created.push(T.cafe.id);
    const owner = new Client(), cashier = new Client();
    await owner.login(T.owner.email, PASSWORD); await cashier.login(T.cashier.email, PASSWORD);
    expect((await owner.me()).status).toBe(200);

    expect((await post(admin, T.cafe.id, "suspend", { reason: "Unpaid dues — contact support" })).status).toBe(200);
    expect(await status(T.cafe.id)).toBe("SUSPENDED");
    // Sessions are revoked via tokenVersion bump → rejected without waiting for expiry.
    expect((await owner.me()).status).toBe(401);
    expect((await cashier.me()).status).toBe(401);
    expect(await new Client().login(T.owner.email, PASSWORD)).toBe(false);
    expect(await new Client().login(T.kitchen.email, PASSWORD)).toBe(false);
    const users = await adminDb.user.findMany({ where: { cafeId: T.cafe.id } });
    expect(users.every((u) => u.tokenVersion >= 1)).toBe(true);

    expect((await post(admin, T.cafe.id, "reactivate")).status).toBe(200);
    expect(await status(T.cafe.id)).toBe("APPROVED");
    expect(await new Client().login(T.owner.email, PASSWORD)).toBe(true);
    expect((await owner.me()).status).toBe(401); // the OLD session stays dead (sessions never come back)
  });

  it("suspend needs a reason; the reason is recorded", async () => {
    const T = await createApprovedCafe("susp2"); created.push(T.cafe.id);
    expect((await post(admin, T.cafe.id, "suspend")).status).toBe(400);
    expect(await status(T.cafe.id)).toBe("APPROVED");
    await post(admin, T.cafe.id, "suspend", { reason: "Selling expired stock (complaint #42)" });
    const a = await adminDb.auditLog.findFirstOrThrow({ where: { cafeId: T.cafe.id, action: "cafe.suspend" } });
    expect(a.meta).toMatchObject({ reason: "Selling expired stock (complaint #42)", from: "APPROVED", to: "SUSPENDED" });
  });
});

describe("bulk actions", () => {
  it("approves many at once and reports per-café failures without aborting", async () => {
    const [a, b, c] = await Promise.all([registerCafe(), registerCafe(), registerCafe()]);
    created.push(a.cafeId, b.cafeId, c.cafeId);
    await post(admin, c.cafeId, "approve"); // c is already approved → should fail in the batch
    const r = await admin.post("/api/admin/cafes/bulk", { ids: [a.cafeId, b.cafeId, c.cafeId], action: "approve" });
    expect(r.status).toBe(200);
    const out = await r.json();
    expect(out.done.sort()).toEqual([a.cafeId, b.cafeId].sort());
    expect(out.failed).toHaveLength(1);
    expect(out.failed[0]).toMatchObject({ id: c.cafeId });
    expect(await status(a.cafeId)).toBe("APPROVED");
    expect(await status(b.cafeId)).toBe("APPROVED");
  });

  it("bulk reject/suspend require a reason, and inputs are validated", async () => {
    const a = await registerCafe(); created.push(a.cafeId);
    const noReason = await (await admin.post("/api/admin/cafes/bulk", { ids: [a.cafeId], action: "reject" })).json();
    expect(noReason.done).toEqual([]);
    expect(noReason.failed).toHaveLength(1);
    expect((await admin.post("/api/admin/cafes/bulk", { ids: [], action: "approve" })).status).toBe(422);
    expect((await admin.post("/api/admin/cafes/bulk", { ids: ["nope"], action: "approve" })).status).toBe(422);
    expect((await admin.post("/api/admin/cafes/bulk", { ids: [a.cafeId], action: "delete" })).status).toBe(422);
    expect((await admin.post("/api/admin/cafes/bulk", { ids: Array(101).fill(a.cafeId), action: "approve" })).status).toBe(422);
    expect(await status(a.cafeId)).toBe("PENDING");
  });
});

describe("reset owner password", () => {
  it("returns a one-time password, revokes sessions, and the old password stops working", async () => {
    const T = await createApprovedCafe("pw"); created.push(T.cafe.id);
    const old = new Client(); await old.login(T.owner.email, PASSWORD);
    const r = await post(admin, T.cafe.id, "reset-password");
    expect(r.status).toBe(200);
    const { tempPassword, ownerEmail } = await r.json();
    expect(ownerEmail).toBe(T.owner.email);
    expect(tempPassword).toHaveLength(12);

    expect((await old.me()).status).toBe(401);
    expect(await new Client().login(T.owner.email, PASSWORD)).toBe(false);
    expect(await new Client().login(T.owner.email, tempPassword)).toBe(true);

    // The temp password is not persisted anywhere readable.
    const audit = await adminDb.auditLog.findFirstOrThrow({ where: { cafeId: T.cafe.id, action: "user.password_reset" } });
    expect(JSON.stringify(audit)).not.toContain(tempPassword);
    const n = await adminDb.notification.findFirstOrThrow({ where: { cafeId: T.cafe.id, template: "user.password_reset" } });
    expect(JSON.stringify(n)).not.toContain(tempPassword);
  });
});

describe("impersonation (view as owner)", () => {
  it("is audited, scoped to one café, and fully reversible", async () => {
    const T = await createApprovedCafe("imp"); created.push(T.cafe.id);
    const a = await adminClient();
    expect((await a.me()).status).toBe(403); // plain admin has no café

    const start = await post(a, T.cafe.id, "impersonate");
    expect(start.status).toBe(200);
    expect(a.has("cafeos_imp")).toBe(true);

    const me = (await a.me()).body;
    expect(me).toMatchObject({ role: "OWNER", cafeId: T.cafe.id, impersonating: true });
    expect(me.permissions).not.toContain("platform.cafes.manage");
    // While viewing as owner the admin can't use platform powers (no privilege mixing)…
    expect((await a.get("/api/admin/stats")).status).toBe(403);
    expect((await post(a, T.cafe.id, "suspend", { reason: "should not be allowed" })).status).toBe(403);
    // …and the dashboard shows the audit banner.
    const html = await (await a.get("/dashboard")).text();
    expect(html).toContain("as its owner");

    const stop = await a.post("/api/v1/impersonation/stop");
    expect(stop.status).toBe(200);
    expect((await stop.json()).redirect).toBe(`/admin/cafes/${T.cafe.id}`);
    expect(a.has("cafeos_imp")).toBe(false);
    expect((await a.get("/api/admin/stats")).status).toBe(200); // platform powers are back

    const actions = (await adminDb.auditLog.findMany({ where: { cafeId: T.cafe.id, action: { startsWith: "impersonation." } }, orderBy: { createdAt: "asc" } })).map((x) => x.action);
    expect(actions).toEqual(["impersonation.start", "impersonation.stop"]);
  });

  it("the impersonation cookie can't be forged, replayed by another account, or used by a café user", async () => {
    const T = await createApprovedCafe("imp2"); created.push(T.cafe.id);
    const other = await createApprovedCafe("imp3"); created.push(other.cafe.id);

    const a = await adminClient(); await post(a, T.cafe.id, "impersonate");
    const cookie = a.jar.get("cafeos_imp")!;

    // Another super-admin session presenting someone else's cookie gets nothing.
    const { hashPassword } = await import("@/server/auth/password");
    const second = await adminDb.user.upsert({
      where: { email: "api-admin2@test.local" }, update: { isActive: true },
      create: { email: "api-admin2@test.local", name: "Second Admin", passwordHash: await hashPassword("ApiAdmin#456"), role: "SUPER_ADMIN", permissions: [] },
    });
    expect(second.id).not.toBe(T.owner.id);
    const a2 = new Client(); expect(await a2.login("api-admin2@test.local", "ApiAdmin#456")).toBe(true);
    a2.jar.set("cafeos_imp", cookie);
    expect((await a2.me()).status).toBe(403); // cookie is bound to the first admin's user id → ignored
    // A café owner presenting it stays in their own café.
    const o = new Client(); await o.login(other.owner.email, PASSWORD); o.jar.set("cafeos_imp", cookie);
    expect((await o.me()).body).toMatchObject({ cafeId: other.cafe.id, impersonating: false });
    // Tampered payload is rejected.
    const forged = new Client(); await forged.login(other.owner.email, PASSWORD);
    forged.jar.set("cafeos_imp", `${Buffer.from(JSON.stringify({ admin: other.owner.id, cafe: T.cafe.id, exp: 9e9 })).toString("base64url")}.${cookie.split(".")[1]}`);
    expect((await forged.me()).body.cafeId).toBe(other.cafe.id);
  });

  it("stop is rejected when not impersonating; unknown café can't be impersonated", async () => {
    const a = await adminClient();
    expect((await a.post("/api/v1/impersonation/stop")).status).toBe(403); // admin with no café can't even reach it
    expect((await post(a, "01a24c02-0000-7000-8000-000000000000", "impersonate")).status).toBe(404);
  });
});

describe("audit log API", () => {
  it("lists newest first, filters by action prefix and café", async () => {
    const reg = await registerCafe(); created.push(reg.cafeId);
    await post(admin, reg.cafeId, "approve");
    const all = await (await admin.get(`/api/admin/audit?cafeId=${reg.cafeId}`)).json();
    expect(all.rows.map((r: { action: string }) => r.action)).toEqual(["cafe.approve", "cafe.submit"]);
    const onlyCafe = await (await admin.get(`/api/admin/audit?cafeId=${reg.cafeId}&action=cafe.`)).json();
    expect(onlyCafe.total).toBe(2);
    expect((await (await admin.get(`/api/admin/audit?cafeId=${reg.cafeId}&action=impersonation.`)).json()).total).toBe(0);
    expect((await admin.get("/api/admin/audit?page=abc")).status).toBe(422);
  });

  it("the audit log is append-only even for the application's DB role", async () => {
    const { Client: Pg } = await import("pg");
    const pg = new Pg({ connectionString: process.env.DATABASE_URL }); await pg.connect();
    await expect(pg.query(`DELETE FROM "AuditLog"`)).rejects.toThrow(/permission denied/i);
    await pg.end();
  });
});

describe("admin pages render", () => {
  it("dashboard, registry, detail and audit pages", async () => {
    const reg = await registerCafe(); created.push(reg.cafeId);
    for (const p of ["/admin", "/admin/cafes", `/admin/cafes?q=${encodeURIComponent(reg.body.name)}&status=PENDING`, `/admin/cafes/${reg.cafeId}`, "/admin/audit", "/admin/audit?action=cafe."]) {
      const r = await admin.get(p);
      expect(r.status, p).toBe(200);
    }
    const detail = await (await admin.get(`/admin/cafes/${reg.cafeId}`)).text();
    expect(detail).toContain(reg.body.name);
    expect(detail).toContain("Approve");
    // Everything needed to decide is on the page itself.
    expect(detail).toContain("Verification");
    expect(detail).toContain("Owner&#x27;s phone verified by OTP");
    expect(detail).toContain("Documents the owner uploaded");
    expect(detail).toMatch(/src="\/api\/files\/private\/[a-f0-9]{32}\.pdf\?exp=\d+&amp;sig=[\w-]+"/); // inline PDF preview
    expect(detail).toMatch(/<img[^>]+src="\/api\/files\/private\/[a-f0-9]{32}\.png/); // inline ID image
    expect(detail).toContain(reg.body.fssai);
    expect(detail).toContain("openstreetmap.org/export/embed.html");
    expect((await admin.get("/admin/cafes/not-a-uuid")).status).toBe(404);
  });
});
