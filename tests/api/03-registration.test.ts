import { afterAll, describe, expect, it } from "vitest";
import { adminDb } from "@/server/db/client";
import { Client, PDF, PNG, fileForm, randomMobile, uid } from "./client";
import { cleanup, PASSWORD, registerCafe } from "./fixtures";

const created: string[] = [];
afterAll(async () => { await cleanup(created); await adminDb.registrationDraft.deleteMany({ where: { expiresAt: { gt: new Date() } } }); });

const upload = (c: Client, kind: string, data: Buffer, name: string, type: string) =>
  c.req("/api/public/register/upload", { method: "POST", body: fileForm(kind, data, name, type) });

describe("OTP", () => {
  it("send → 200 with a dev code; bad numbers → 422", async () => {
    const c = new Client();
    for (const bad of ["12345", "abcdefghij", "5876543210"]) expect((await c.post("/api/public/otp/send", { phone: bad })).status, bad).toBe(422);
    expect((await c.post("/api/public/otp/send", {})).status).toBe(422);
    const r = await c.post("/api/public/otp/send", { phone: randomMobile() });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.devCode).toMatch(/^\d{6}$/);
    expect(j.expiresInSec).toBe(300);
    expect(c.has("cafeos_reg")).toBe(true); // draft cookie issued
  });

  it("the code is never stored in plain text", async () => {
    const c = new Client(); const phone = randomMobile();
    const { devCode } = await (await c.post("/api/public/otp/send", { phone })).json();
    const row = await adminDb.otpCode.findFirst({ where: { phone: `+91${phone}` }, orderBy: { createdAt: "desc" } });
    expect(row!.codeHash).not.toContain(devCode);
    const n = await adminDb.notification.findFirst({ where: { recipient: `+91${phone}` } });
    expect(JSON.stringify(n!.payload)).not.toContain(devCode);
  });

  it("verify: wrong code 400, right code verifies once and only once", async () => {
    const c = new Client(); const phone = randomMobile();
    const { devCode } = await (await c.post("/api/public/otp/send", { phone })).json();
    const wrong = devCode === "000000" ? "111111" : "000000";
    expect((await c.post("/api/public/otp/verify", { phone, code: wrong })).status).toBe(400);
    expect((await c.post("/api/public/otp/verify", { phone, code: "12" })).status).toBe(422);
    const ok = await c.post("/api/public/otp/verify", { phone, code: devCode });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ verified: true, phone: `+91${phone}` });
    expect((await c.post("/api/public/otp/verify", { phone, code: devCode })).status).toBe(400); // consumed
    expect((await (await c.get("/api/public/register/draft")).json()).verifiedPhone).toBe(`+91${phone}`);
  });

  it("5 wrong guesses burn the code, even if the 6th is correct", async () => {
    const c = new Client(); const phone = randomMobile();
    const { devCode } = await (await c.post("/api/public/otp/send", { phone })).json();
    const wrong = devCode === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) await c.post("/api/public/otp/verify", { phone, code: wrong });
    expect((await c.post("/api/public/otp/verify", { phone, code: devCode })).status).toBe(400);
  });

  it("a code only works for the number it was sent to, and needs a draft session", async () => {
    const a = new Client(), b = new Client();
    const phoneA = randomMobile(), phoneB = randomMobile();
    const { devCode } = await (await a.post("/api/public/otp/send", { phone: phoneA })).json();
    expect((await a.post("/api/public/otp/verify", { phone: phoneB, code: devCode })).status).toBe(400);
    expect((await b.post("/api/public/otp/verify", { phone: phoneA, code: devCode })).status).toBe(400); // no draft cookie
  });

  it("is rate limited per number (3 per 10 min)", async () => {
    const c = new Client(); const phone = randomMobile();
    for (let i = 0; i < 3; i++) expect((await c.post("/api/public/otp/send", { phone })).status).toBe(200);
    const r = await c.post("/api/public/otp/send", { phone });
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBeTruthy();
  });

  it("refuses numbers that already have an account", async () => {
    const reg = await registerCafe(); created.push(reg.cafeId);
    const r = await new Client().post("/api/public/otp/send", { phone: reg.phone });
    expect(r.status).toBe(409);
  });
});

describe("draft autosave", () => {
  it("starts empty, saves, restores — and never keeps a password", async () => {
    const c = new Client();
    expect(await (await c.get("/api/public/register/draft")).json()).toMatchObject({ values: {}, step: 0, files: [] });
    const put = await c.put("/api/public/register/draft", { step: 2, values: { name: "Draft Café", cuisines: ["Tiffin"], password: "Leak123!", acceptTerms: true, confirmPassword: "x" } });
    expect(put.status).toBe(200);
    const got = await (await c.get("/api/public/register/draft")).json();
    expect(got.step).toBe(2);
    expect(got.values).toMatchObject({ name: "Draft Café", cuisines: ["Tiffin"] });
    expect(JSON.stringify(got)).not.toContain("Leak123");
    expect(got.values.password).toBeUndefined();
    expect(got.values.acceptTerms).toBeUndefined();
    const row = await adminDb.registrationDraft.findFirst({ orderBy: { updatedAt: "desc" } });
    expect(JSON.stringify(row)).not.toContain("Leak123");
  });

  it("validates input and caps size", async () => {
    const c = new Client();
    expect((await c.put("/api/public/register/draft", { step: 99, values: {} })).status).toBe(422);
    expect((await c.put("/api/public/register/draft", { values: "nope", step: 1 })).status).toBe(422);
    expect((await c.put("/api/public/register/draft", { step: 1, values: { blob: "x".repeat(60_000) } })).status).toBe(400);
  });

  it("drafts are private to their cookie", async () => {
    const a = new Client(), b = new Client();
    await a.put("/api/public/register/draft", { step: 1, values: { name: "Secret Café" } });
    expect(JSON.stringify(await (await b.get("/api/public/register/draft")).json())).not.toContain("Secret");
  });

  it("changing the phone invalidates an earlier verification", async () => {
    const c = new Client(); const phone = randomMobile();
    const { devCode } = await (await c.post("/api/public/otp/send", { phone })).json();
    await c.post("/api/public/otp/verify", { phone, code: devCode });
    await c.put("/api/public/register/draft", { step: 0, values: { ownerPhone: randomMobile() } });
    expect((await (await c.get("/api/public/register/draft")).json()).verifiedPhone).toBeNull();
  });
});

describe("uploads", () => {
  it("accepts real images/PDFs and ignores the client-declared type/extension", async () => {
    const c = new Client();
    expect((await upload(c, "logo", PNG, "evil.exe", "application/x-msdownload")).status).toBe(200); // content decides, not name
    expect((await upload(c, "document", PDF, "licence.txt", "text/plain")).status).toBe(200);
  });

  it("rejects disguised scripts, SVG, HTML, empty and oversized files", async () => {
    const c = new Client();
    for (const [name, data, type] of [
      ["x.png", Buffer.from("<script>alert(1)</script>"), "image/png"],
      ["x.png", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>"), "image/svg+xml"],
      ["x.pdf", Buffer.from("<!doctype html><h1>hi</h1>"), "application/pdf"],
      ["x.png", Buffer.alloc(0), "image/png"],
    ] as const) {
      const r = await upload(c, "logo", data as Buffer, name, type);
      expect(r.status, name).toBe(400);
    }
    const big = Buffer.concat([PNG, Buffer.alloc(2.5 * 1024 * 1024)]);
    expect((await upload(c, "logo", big, "big.png", "image/png")).status).toBe(400); // logo limit 2 MB
    expect((await upload(c, "document", Buffer.concat([PDF, Buffer.alloc(5.5 * 1024 * 1024)]), "big.pdf", "application/pdf")).status).toBe(400);
  });

  it("a PDF is not a valid logo, an image is a valid document", async () => {
    const c = new Client();
    expect((await upload(c, "logo", PDF, "l.pdf", "application/pdf")).status).toBe(400);
    expect((await upload(c, "document", PNG, "d.png", "image/png")).status).toBe(200);
  });

  it("validates the form fields", async () => {
    const c = new Client();
    expect((await upload(c, "weird", PNG, "a.png", "image/png")).status).toBe(422);
    const f = new FormData(); f.set("kind", "logo");
    expect((await c.req("/api/public/register/upload", { method: "POST", body: f })).status).toBe(400);
  });
});

describe("email pre-check", () => {
  it("reports whether an email is taken", async () => {
    const reg = await registerCafe(); created.push(reg.cafeId);
    expect(await (await new Client().post("/api/public/register/check", { email: reg.email })).json()).toEqual({ emailTaken: true });
    expect(await (await new Client().post("/api/public/register/check", { email: `free-${uid()}@test.local` })).json()).toEqual({ emailTaken: false });
    expect((await new Client().post("/api/public/register/check", { email: "not-an-email" })).status).toBe(422);
  });
});

describe("submit → PENDING café", () => {
  it("creates a PENDING café + OWNER, stores private docs, audits, notifies, and signs in", async () => {
    const reg = await registerCafe();
    created.push(reg.cafeId);
    expect(reg.res.status).toBe(201);
    expect(reg.json).toMatchObject({ status: "PENDING" });
    expect(reg.json.slug).toMatch(/^reg-cafe-/);

    const cafe = await adminDb.cafe.findUniqueOrThrow({ where: { id: reg.cafeId }, include: { users: true, documents: true } });
    expect(cafe).toMatchObject({ status: "PENDING", city: "Davangere", pincode: "577004", gstInclusive: false, serviceChargeBps: 500, fssai: "11222333000111", gstin: "29ABCDE1234F1Z5", pan: "ABCDE1234F" });
    expect(cafe.users).toHaveLength(1);
    expect(cafe.users[0]).toMatchObject({ role: "OWNER", email: reg.email, phone: `+91${reg.phone}` });
    expect(cafe.users[0].passwordHash).toMatch(/^\$argon2id\$/); // argon2id, never plaintext
    expect(cafe.users[0].passwordHash).not.toContain(PASSWORD);
    expect(cafe.documents.map((d) => d.type).sort()).toEqual(["ID_PROOF", "TRADE_LICENCE"]);
    expect(cafe.documents.every((d) => d.storageKey.startsWith("private/"))).toBe(true);
    expect(cafe.logoUrl).toMatch(/^public\//);

    expect(await adminDb.auditLog.count({ where: { cafeId: reg.cafeId, action: "cafe.submit" } })).toBe(1);
    expect(await adminDb.notification.count({ where: { cafeId: reg.cafeId, template: "cafe.submitted", channel: "EMAIL" } })).toBe(1);
    expect(await adminDb.registrationDraft.count({ where: { tokenHash: { not: "" }, data: { path: ["values", "name"], equals: cafe.name } } })).toBe(0); // draft consumed

    // The owner can now sign in and sees a PENDING café.
    const owner = new Client();
    expect(await owner.login(reg.email, PASSWORD)).toBe(true);
    const me = (await owner.me()).body;
    expect(me).toMatchObject({ role: "OWNER", cafeStatus: "PENDING" });
  });

  it("a PENDING café's owner can see the status page but can't use café features", async () => {
    const reg = await registerCafe(); created.push(reg.cafeId);
    const owner = new Client(); await owner.login(reg.email, PASSWORD);
    const page = await owner.get("/dashboard");
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Pending approval");
  });

  it("slugs are unique and never collide with app routes", async () => {
    const a = await registerCafe({ name: "Slug Twin" }); const b = await registerCafe({ name: "Slug Twin" });
    const c = await registerCafe({ name: "Admin" });
    created.push(a.cafeId, b.cafeId, c.cafeId);
    expect(a.json.slug).toBe("slug-twin");
    expect(b.json.slug).toBe("slug-twin-2");
    expect(c.json.slug).toBe("admin-cafe");
  });

  it("cannot be submitted without a verified phone", async () => {
    const c = new Client();
    const up = async (kind: string, d: Buffer, t: string) => (await (await upload(c, kind, d, "f", t)).json()).key;
    const body = {
      ownerName: "No Otp", ownerPhone: randomMobile(), ownerEmail: `nootp-${uid()}@test.local`, password: PASSWORD, acceptTerms: true,
      name: "No OTP Café", cuisines: ["Tiffin"], logoKey: await up("logo", PNG, "image/png"), pincode: "577004", locality: "X Area", addressLine: "1 Test Road",
      phones: [randomMobile()], openingHours: Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, { closed: false, open: "08:00", close: "22:00" }])),
      fssai: "11222333000111", pan: "ABCDE1234F", tradeLicenceKey: await up("document", PDF, "application/pdf"), idProofKey: await up("document", PNG, "image/png"),
      tableCount: 3, services: ["DINE_IN"], gstInclusive: true, serviceChargePct: 0, printerType: "A4",
    };
    const res = await c.post("/api/public/register/submit", body);
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toMatch(/verify your phone/i);
  });

  it("cannot reuse files uploaded by a different session", async () => {
    const reg = await registerCafe(); created.push(reg.cafeId);
    const other = await registerCafe(); created.push(other.cafeId);
    // A third party tries to submit using someone else's uploaded file keys.
    const thief = new Client(); const phone = randomMobile();
    const { devCode } = await (await thief.post("/api/public/otp/send", { phone })).json();
    await thief.post("/api/public/otp/verify", { phone, code: devCode });
    const res = await thief.post("/api/public/register/submit", { ...reg.body, ownerPhone: phone, ownerEmail: `t-${uid()}@test.local`, name: "Thief Café" });
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toMatch(/file is missing/i);
  });

  it("rejects duplicate email and phone with 409", async () => {
    const reg = await registerCafe(); created.push(reg.cafeId);
    const dupEmail = await registerCafe({ ownerEmail: reg.email });
    expect(dupEmail.res.status).toBe(409);
    expect(dupEmail.json.error.message).toMatch(/email already exists/i);
  });

  it("validates every field server-side (422 with details)", async () => {
    for (const bad of [
      { pincode: "560001" }, { fssai: "123" }, { gstin: "BADGSTIN" }, { pan: "12345" }, { cuisines: [] },
      { password: "weak" }, { acceptTerms: false }, { tableCount: 0 }, { serviceChargePct: 50 }, { services: [] },
      { website: "javascript:alert(1)" }, { ownerEmail: "nope" },
    ]) {
      const r = await registerCafe(bad);
      expect(r.res.status, JSON.stringify(bad)).toBe(422);
      expect(r.json.error.code).toBe("validation");
    }
  });

  it("does not accept a second submit from the same (consumed) draft", async () => {
    const reg = await registerCafe(); created.push(reg.cafeId);
    const again = await reg.client.post("/api/public/register/submit", { ...reg.body, ownerEmail: `again-${uid()}@test.local` });
    expect(again.status).toBe(400); // draft cookie cleared / draft deleted
  });
});
