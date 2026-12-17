import { z } from "zod";
import { phone } from "@/schemas/register";
import { ApiError, clientIp, publicRoute } from "@/server/http";
import { findPublicCafe } from "@/server/platform/public-cafe";
import { sendOtp } from "@/server/platform/otp";

export const POST = publicRoute({ name: "reserve-otp", limit: 20, windowSec: 3600 }, async (req, ctx: RouteContext<"/api/public/cafes/[slug]/otp">) => {
  const { slug } = await ctx.params;
  const { phone: p } = z.object({ phone }).parse(await req.json());
  if (!(await findPublicCafe(slug))) throw ApiError.notFound("Café not found");
  return Response.json(await sendOtp(p, clientIp(req), "RESERVE"));
});
