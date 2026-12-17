import { createHash, randomInt } from "node:crypto";
import { isLocalAddress } from "@/lib/local-address";
import { normalizeIndianPhone } from "@/lib/phone";
import { adminDb } from "@/server/db/client";
import { ApiError, enforceRateLimit } from "@/server/http";
import { notify } from "@/server/notify";
import { safeEqual } from "@/server/security/signed";

type Purpose = "REGISTER" | "LOGIN" | "RESET" | "RESERVE";
const TTL_MS = 5 * 60_000;
const MAX_ATTEMPTS = 5;

const hashCode = (phone: string, code: string) =>
  createHash("sha256").update(`${phone}:${code}:${process.env.AUTH_SECRET ?? ""}`).digest("hex");

/**
 * In dev/test the code is echoed back so you can finish registration without an SMS gateway.
 * A production build does so only for `npm run fast`, and never on a public address.
 */
export const echoOtp = () =>
  process.env.NODE_ENV !== "production"
    ? process.env.OTP_DEV_ECHO !== "false"
    : process.env.OTP_DEV_ECHO === "local" && isLocalAddress(process.env.NEXT_PUBLIC_APP_URL);

export async function sendOtp(rawPhone: string, ip: string, purpose: Purpose = "REGISTER") {
  const phone = normalizeIndianPhone(rawPhone);
  if (!phone) throw ApiError.badRequest("Enter a valid 10-digit mobile number");

  enforceRateLimit(`otp:send:phone:${phone}`, 3, 10 * 60);
  enforceRateLimit(`otp:send:ip:${ip}`, 12, 60 * 60);

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await adminDb.otpCode.create({
    data: { phone, purpose, codeHash: hashCode(phone, code), expiresAt: new Date(Date.now() + TTL_MS) },
  });
  await notify({
    channel: "SMS",
    template: "otp",
    to: phone,
    body: `${code} is your CafeOS verification code. It expires in 5 minutes. Do not share it.`,
  });
  return { phone, expiresInSec: TTL_MS / 1000, ...(echoOtp() ? { devCode: code } : {}) };
}

/** Returns true once, for the correct code. Wrong guesses are counted; 5 strikes burns the code. */
export async function verifyOtp(rawPhone: string, code: string, purpose: Purpose = "REGISTER") {
  const phone = normalizeIndianPhone(rawPhone);
  if (!phone || !/^\d{6}$/.test(code)) return false;

  const otp = await adminDb.otpCode.findFirst({
    where: { phone, purpose, consumedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  if (!otp || otp.attempts >= MAX_ATTEMPTS) return false;

  if (!safeEqual(otp.codeHash, hashCode(phone, code))) {
    await adminDb.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
    return false;
  }
  // Consume atomically so a code can't be verified twice by racing requests.
  const res = await adminDb.otpCode.updateMany({ where: { id: otp.id, consumedAt: null }, data: { consumedAt: new Date() } });
  return res.count === 1;
}
