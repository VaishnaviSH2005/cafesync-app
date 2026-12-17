import { z } from "zod";
import { phone as phoneField } from "@/schemas/register";
import { ApiError, enforceRateLimit, clientIp, publicRoute } from "@/server/http";
import { verifyOtp } from "@/server/platform/otp";
import { getDraft, markPhoneVerified } from "@/server/platform/registration";

const body = z.object({ phone: phoneField, code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code") });

export const POST = publicRoute({ name: "otp-verify", limit: 30, windowSec: 600 }, async (req) => {
  const { phone, code } = body.parse(await req.json());
  enforceRateLimit(`otp:verify:phone:${phone}`, 10, 600);
  enforceRateLimit(`otp:verify:ip:${clientIp(req)}`, 30, 600);

  if (!(await getDraft())) throw ApiError.badRequest("Your registration session expired. Please refresh and start again.");
  if (!(await verifyOtp(phone, code))) throw ApiError.badRequest("That code is incorrect or has expired.");
  await markPhoneVerified(phone);
  return Response.json({ verified: true, phone });
});
