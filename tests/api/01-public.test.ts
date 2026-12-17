import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { signedFileUrl } from "@/server/security/signed";
import { BASE, Client, PDF, PNG, fileForm } from "./client";

const c = () => new Client();

describe("platform basics", () => {
  it("GET /api/health → ok with DB up, and reveals nothing else", async () => {
    const r = await c().get("/api/health");
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ status: "ok", db: "up" });
  });

  it("sends security headers and hides the framework", async () => {
    const r = await c().get("/login");
    expect(r.status).toBe(200);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(r.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(r.headers.get("strict-transport-security")).toContain("max-age=");
    expect(r.headers.get("x-powered-by")).toBeNull();
  });

  it("public pages render", async () => {
    for (const p of ["/", "/login", "/register", "/terms", "/privacy"]) expect((await c().get(p)).status, p).toBe(200);
  });

  it("unknown routes 404", async () => expect((await c().get("/nope-nothing")).status).toBe(404));
});

describe("anonymous access is refused", () => {
  it.each(["/dashboard", "/dashboard/resubmit", "/admin", "/admin/cafes", "/admin/audit"])("page %s redirects to /login", async (p) => {
    const r = await c().get(p);
    expect(r.status).toBe(307);
    expect(r.headers.get("location")).toContain("/login?next=");
  });

  it.each([
    ["GET", "/api/v1/me"],
    ["GET", "/api/admin/stats"],
    ["GET", "/api/admin/audit"],
    ["GET", "/api/admin/cafes"],
    ["GET", "/api/admin/cafes/00000000-0000-7000-8000-000000000000"],
    ["POST", "/api/admin/cafes/00000000-0000-7000-8000-000000000000/approve"],
    ["POST", "/api/admin/cafes/bulk"],
    ["POST", "/api/v1/cafe/resubmit"],
    ["POST", "/api/v1/impersonation/stop"],
  ])("%s %s → 401", async (method, path) => {
    const r = await c().req(path, { method, json: method === "POST" ? {} : undefined });
    expect(r.status).toBe(401);
    expect((await r.json()).error.code).toBe("unauthorized");
  });
});

describe("file serving", () => {
  it("private documents need a valid signed link", async () => {
    const key = "private/" + "f".repeat(32) + ".pdf";
    expect((await c().get(`/api/files/private/${"f".repeat(32)}.pdf`)).status).toBe(403); // no signature
    expect((await c().get(`/api/files/private/${"f".repeat(32)}.pdf?exp=9999999999&sig=forged`)).status).toBe(403);
    const url = signedFileUrl(key, 600);
    expect((await c().get(url)).status).toBe(404); // valid signature, file doesn't exist
    const expired = signedFileUrl(key, -10);
    expect((await c().get(expired)).status).toBe(403);
  });

  it("rejects traversal in file names", async () => {
    for (const p of ["/api/files/public/..%2F..%2F.env", "/api/files/public/%2e%2e%2fpackage.json", "/api/files/private/..%2F..%2F.env.test?exp=9999999999&sig=x"]) {
      expect([400, 403, 404], p).toContain((await c().get(p)).status);
    }
    expect(readFileSync(".env.test", "utf8")).toContain("cafeos_test"); // sanity: secrets exist but weren't served
  });

  it("uploaded public images are served immutable with nosniff; private ones sandboxed & no-store", async () => {
    const client = c();
    const up = await client.req("/api/public/register/upload", { method: "POST", body: fileForm("logo", PNG, "l.png", "image/png") });
    expect(up.status).toBe(200);
    const { key } = await up.json();
    const img = await client.get(`/api/files/${key}`);
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
    expect(img.headers.get("cache-control")).toContain("immutable");
    expect(img.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await img.arrayBuffer()).equals(PNG)).toBe(true);

    const doc = await (await client.req("/api/public/register/upload", { method: "POST", body: fileForm("document", PDF, "d.pdf", "application/pdf") })).json();
    expect((await client.get(`/api/files/${doc.key}`)).status).toBe(403); // not reachable without a signature
    const signed = await client.get(signedFileUrl(doc.key, 300));
    expect(signed.status).toBe(200);
    expect(signed.headers.get("content-type")).toBe("application/pdf");
    expect(signed.headers.get("cache-control")).toBe("private, no-store");
    expect(signed.headers.get("content-security-policy")).toContain("frame-ancestors 'self'");
  });
});

describe("CSRF / origin protection", () => {
  it("cross-site mutations on public endpoints are blocked", async () => {
    const r = await c().post("/api/public/register/check", { email: "a@b.co" }, { origin: "https://evil.example" });
    expect(r.status).toBe(403);
    const ok = await c().post("/api/public/register/check", { email: "a@b.co" }, { origin: BASE });
    expect(ok.status).toBe(200);
  });
});
