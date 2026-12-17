import { z } from "zod";
import { phone as phoneField } from "@/schemas/register";
import { ApiError, clientIp, publicRoute } from "@/server/http";
import { sendOtp } from "@/server/platform/otp";
import { ensureDraft, isPhoneTaken } from "@/server/platform/registration";

const body = z.object({ phone: phoneField });

export const POST = publicRoute({ name: "otp-send", limit: 20, windowSec: 3600 }, async (req) => {
  const { phone } = body.parse(await req.json()); // normalised to +91XXXXXXXXXX or rejected with 422
  if (await isPhoneTaken(phone)) {
    throw ApiError.conflict("This number is already registered. Try signing in instead.");
  }
  await ensureDraft(); // sets the httpOnly draft cookie that verification is later tied to
  return Response.json(await sendOtp(phone, clientIp(req)));
});
