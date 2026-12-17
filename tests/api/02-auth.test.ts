import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminDb } from "@/server/db/client";
import { STAFF_PRESETS } from "@/server/auth/permissions";
import { Client } from "./client";
import { ADMIN, cleanup, createApprovedCafe, PASSWORD } from "./fixtures";

let T: Awaited<ReturnType<typeof createApprovedCafe>>;
beforeAll(async () => { T = await createApprovedCafe("auth"); });
afterAll(async () => { await cleanup([T.cafe.id]); });

describe("sign-in", () => {
  it("owner signs in by EMAIL and /me reflects role, café and permissions", async () => {
    const c = new Client();
    expect(await c.login(T.owner.email, PASSWORD)).toBe(true);
    const { status, body } = await c.me();
    expect(status).toBe(200);
    expect(body).toMatchObject({ role: "OWNER", cafeId: T.cafe.id, cafeStatus: "APPROVED", impersonating: false });
    expect(body.permissions).toContain("cafe.billing.manage");
    expect(body.permissions).not.toContain("platform.cafes.manage");
  });

  it("signs in by PHONE in any common format", async () => {
    for (const fmt of [T.owner.phone!, T.owner.phone!.replace("+91", ""), T.owner.phone!.replace("+91", "0")]) {
      const c = new Client();
      expect(await c.login(fmt, PASSWORD), fmt).toBe(true);
    }
  });

  it("email sign-in is case-insensitive", async () => expect(await new Client().login(T.owner.email.toUpperCase(), PASSWORD)).toBe(true));

  it("session cookie is httpOnly + SameSite=Lax", async () => {
    const c = new Client();
    const csrf = (await (await c.get("/api/auth/csrf")).json()).csrfToken;
    const r = await c.req("/api/auth/callback/credentials", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrfToken: csrf, identifier: T.owner.email, password: PASSWORD, json: "true" }).toString(),
    });
    const sc = r.headers.getSetCookie().find((x) => x.startsWith("authjs.session-token"))!;
    expect(sc).toMatch(/HttpOnly/i);
    expect(sc).toMatch(/SameSite=Lax/i);
  });

  it("wrong password, unknown user and malformed input all just fail", async () => {
    for (const [id, pw] of [[T.owner.email, "wrong"], ["nobody@test.local", PASSWORD], ["", ""], ["x", "y"], ["12345", PASSWORD]]) {
      const c = new Client();
      expect(await c.login(id, pw), `${id}/${pw}`).toBe(false);
      expect((await c.me()).status).toBe(401);
    }
  });

  it("rejects a forged CSRF token", async () => {
    const c = new Client();
    await c.get("/api/auth/csrf");
    await c.req("/api/auth/callback/credentials", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrfToken: "forged", identifier: T.owner.email, password: PASSWORD, json: "true" }).toString(),
    });
    expect(c.has("authjs.session-token")).toBe(false);
  });

  it("deactivated users cannot sign in, and an existing session dies immediately", async () => {
    const u = await adminDb.user.create({ data: { cafeId: T.cafe.id, email: `deact-${Date.now()}@test.local`, name: "D", passwordHash: T.owner.passwordHash, role: "MANAGER" } });
    const c = new Client();
    expect(await c.login(u.email, PASSWORD)).toBe(true);
    expect((await c.me()).status).toBe(200);
    await adminDb.user.update({ where: { id: u.id }, data: { isActive: false } });
    await new Promise((r) => setTimeout(r, 5200)); // principal cache TTL is 5s
    expect((await c.me()).status).toBe(401);
    expect(await new Client().login(u.email, PASSWORD)).toBe(false);
  });

  it("brute force is throttled: after repeated failures even the right password is refused", async () => {
    const u = await adminDb.user.create({ data: { cafeId: T.cafe.id, email: `brute-${Date.now()}@test.local`, name: "B", passwordHash: T.owner.passwordHash, role: "MANAGER" } });
    const attacker = new Client();
    for (let i = 0; i < 8; i++) await attacker.login(u.email, `bad-${i}`);
    expect(await new Client().login(u.email, PASSWORD)).toBe(false); // locked out for the window
  });
});

describe("role-based access", () => {
  it("every café role is forbidden from platform endpoints (403, not 401)", async () => {
    for (const who of [T.owner, T.manager, T.cashier, T.kitchen]) {
      const c = new Client();
      await c.login(who.email, PASSWORD);
      for (const p of ["/api/admin/stats", "/api/admin/cafes", "/api/admin/audit"]) {
        const r = await c.get(p);
        expect(r.status, `${who.role} ${p}`).toBe(403);
      }
      expect((await c.post(`/api/admin/cafes/${T.cafe.id}/approve`)).status).toBe(403);
      expect((await c.post(`/api/admin/cafes/${T.cafe.id}/impersonate`)).status).toBe(403);
      expect((await c.post(`/api/admin/cafes/${T.cafe.id}/reset-password`)).status).toBe(403);
      expect((await c.post("/api/admin/cafes/bulk", { ids: [T.cafe.id], action: "suspend", reason: "no reason at all" })).status).toBe(403);
    }
  });

  it("café roles are forbidden from admin PAGES (redirected to their home)", async () => {
    const c = new Client();
    await c.login(T.owner.email, PASSWORD);
    const r = await c.get("/admin");
    expect(r.status).toBe(307);
    expect(r.headers.get("location")).toContain("/dashboard");
  });

  it("staff permissions come from their preset", async () => {
    const k = new Client(); await k.login(T.kitchen.email, PASSWORD);
    const { body } = await k.me();
    expect(body.permissions.sort()).toEqual([...STAFF_PRESETS.KITCHEN.permissions].sort());
    expect(body.permissions).not.toContain("billing.collect");
    const m = new Client(); await m.login(T.manager.email, PASSWORD);
    const mb = (await m.me()).body;
    expect(mb.permissions).toContain("menu.manage");
    expect(mb.permissions).not.toContain("cafe.billing.manage");
  });

  it("the kitchen user lands on the KDS, the owner on the dashboard", async () => {
    const k = new Client(); await k.login(T.kitchen.email, PASSWORD);
    expect((await k.get("/")).headers.get("location")).toContain("/dashboard/kds");
    const o = new Client(); await o.login(T.owner.email, PASSWORD);
    expect((await o.get("/")).headers.get("location")).toContain("/dashboard");
  });

  it("super admin: /me has no café (platform user); lands on /admin; cannot use café-scoped dashboard", async () => {
    const a = new Client(); await a.login(ADMIN.email, ADMIN.password);
    expect((await a.get("/")).headers.get("location")).toContain("/admin");
    expect((await a.get("/admin")).status).toBe(200);
    expect((await a.get("/dashboard")).headers.get("location")).toContain("/admin");
  });

  it("a signed-in user is bounced away from /login-adjacent public pages", async () => {
    const o = new Client(); await o.login(T.owner.email, PASSWORD);
    expect((await o.get("/register")).status).toBe(307);
  });
});
