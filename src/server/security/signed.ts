import { createHmac, timingSafeEqual } from "node:crypto";

/** Secret for HMAC-signed values (file URLs, impersonation cookie). Falls back to AUTH_SECRET. */
function secret(): string {
  const s = process.env.FILE_SIGNING_SECRET ?? process.env.AUTH_SECRET;
  if (!s || s === "CHANGE_ME") throw new Error("AUTH_SECRET (or FILE_SIGNING_SECRET) must be set");
  return s;
}

export function hmac(data: string): string {
  return createHmac("sha256", secret()).update(data).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Compact signed token: base64url(JSON payload).signature, with an expiry. */
export function signToken<T extends object>(payload: T, ttlSec: number, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(now / 1000) + ttlSec })).toString("base64url");
  return `${body}.${hmac(body)}`;
}

export function verifyToken<T extends object>(token: string | undefined | null, now = Date.now()): (T & { exp: number }) | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig || !safeEqual(sig, hmac(body))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as T & { exp: number };
    return payload.exp * 1000 > now ? payload : null;
  } catch {
    return null;
  }
}

/** Signature for a private file download link. */
export function signFile(key: string, expUnix: number): string {
  return hmac(`file:${key}:${expUnix}`);
}

/** Time-limited URL for a private document (trade licence, ID proof…). */
export function signedFileUrl(key: string, ttlSec = 600, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + ttlSec;
  const name = key.replace(/^private\//, "");
  return `/api/files/private/${encodeURIComponent(name)}?exp=${exp}&sig=${signFile(key, exp)}`;
}

export function verifyFileSignature(key: string, exp: number, sig: string, now = Date.now()): boolean {
  return exp * 1000 > now && safeEqual(sig, signFile(key, exp));
}
