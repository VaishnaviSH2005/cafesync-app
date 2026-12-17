import { describe, expect, it, beforeAll } from "vitest";
import { slugify, RESERVED_SLUGS } from "@/server/platform/slug";
import { generateTempPassword } from "@/server/platform/cafes";
import { signedFileUrl, signToken, verifyFileSignature, verifyToken } from "@/server/security/signed";
import { isValidKey, sniffType } from "@/server/storage";
import { rateLimit } from "@/server/security/rate-limit";

beforeAll(() => { process.env.AUTH_SECRET = "unit-test-secret-0123456789abcdef"; });

describe("slugify", () => {
  it.each([
    ["Kaapi Katte", "kaapi-katte"],
    ["  Benne Mane & Sons!! ", "benne-mane-and-sons"],
    ["Café Déjà Vu", "cafe-deja-vu"],
    ["ಕಾಫಿ ಕಟ್ಟೆ", "cafe"], // no Latin letters → safe fallback
    ["A", "cafe"],
    ["x".repeat(80), "x".repeat(40)],
  ])("%s → %s", (input, out) => expect(slugify(input)).toBe(out));
  it("reserves route-shadowing names", () => {
    for (const s of ["admin", "api", "login", "register", "dashboard", "c"]) expect(RESERVED_SLUGS.has(s)).toBe(true);
  });
});

describe("signed tokens & file links", () => {
  it("round-trips a payload", () => {
    const t = signToken({ admin: "u1", cafe: "c1" }, 60);
    expect(verifyToken<{ admin: string }>(t)?.admin).toBe("u1");
  });
  it("rejects tampering, truncation and expiry", () => {
    const t = signToken({ admin: "u1" }, 60);
    const [body, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ admin: "attacker", exp: 9_999_999_999 })).toString("base64url");
    expect(verifyToken(`${forged}.${sig}`)).toBeNull();
    expect(verifyToken(`${body}.${sig.slice(0, -2)}`)).toBeNull();
    expect(verifyToken("garbage")).toBeNull();
    expect(verifyToken(undefined)).toBeNull();
    expect(verifyToken(signToken({ a: 1 }, 60, Date.now() - 120_000))).toBeNull();
  });
  it("private file links are bound to the key and the expiry", () => {
    const key = "private/" + "a".repeat(32) + ".pdf";
    const url = signedFileUrl(key, 600);
    const q = new URL(url, "http://x").searchParams;
    const exp = Number(q.get("exp")), sig = q.get("sig")!;
    expect(verifyFileSignature(key, exp, sig)).toBe(true);
    expect(verifyFileSignature(key, exp + 1000, sig)).toBe(false); // extended expiry
    expect(verifyFileSignature("private/" + "b".repeat(32) + ".pdf", exp, sig)).toBe(false); // other file
    expect(verifyFileSignature(key, exp, sig, Date.now() + 3_600_000)).toBe(false); // expired
  });
});

describe("upload sniffing", () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  const pdf = new TextEncoder().encode("%PDF-1.7\n...");
  const webp = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
  it("identifies real formats by magic bytes", () => {
    expect(sniffType(png)).toBe("png"); expect(sniffType(jpg)).toBe("jpg");
    expect(sniffType(pdf)).toBe("pdf"); expect(sniffType(webp)).toBe("webp");
  });
  it("rejects scripts, HTML and SVG pretending to be images", () => {
    for (const s of ["<script>alert(1)</script>", "<svg xmlns='http://www.w3.org/2000/svg'/>", "<!doctype html>", "MZ\x90\x00"]) {
      expect(sniffType(new TextEncoder().encode(s))).toBeNull();
    }
  });
  it("storage keys are strict (no path traversal)", () => {
    expect(isValidKey("public/" + "a".repeat(32) + ".png")).toBe(true);
    for (const k of ["../../etc/passwd", "public/../x.png", "public/abc.png", "private/" + "a".repeat(32) + ".exe", "/public/" + "a".repeat(32) + ".png"]) {
      expect(isValidKey(k)).toBe(false);
    }
  });
});

describe("misc", () => {
  it("temp passwords are 12 chars with a letter and a digit, and differ", () => {
    const set = new Set(Array.from({ length: 50 }, generateTempPassword));
    expect(set.size).toBe(50);
    for (const p of set) { expect(p).toHaveLength(12); expect(p).toMatch(/[A-Za-z]/); expect(p).toMatch(/\d/); expect(p).not.toMatch(/[0OIl1]/); }
  });
  it("rate limiter blocks after the limit and resets after the window", () => {
    const k = `t:${Math.random()}`, t0 = 1_000_000;
    for (let i = 0; i < 3; i++) expect(rateLimit(k, 3, 60, t0).ok).toBe(true);
    const blocked = rateLimit(k, 3, 60, t0 + 1000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
    expect(rateLimit(k, 3, 60, t0 + 61_000).ok).toBe(true);
  });
});
