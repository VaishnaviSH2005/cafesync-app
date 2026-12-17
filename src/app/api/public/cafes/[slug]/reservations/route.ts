import { publicBookingInput } from "@/schemas/reservation";
import { ApiError, publicRoute } from "@/server/http";
import { verifyOtp } from "@/server/platform/otp";
import { createPublicReservation } from "@/server/platform/public-cafe";

/** Book a table without an account: validated, phone-verified by OTP, race-safe in the database. */
export const POST = publicRoute({ name: "reserve", limit: 15, windowSec: 3600 }, async (req, ctx: RouteContext<"/api/public/cafes/[slug]/reservations">) => {
  const { slug } = await ctx.params;
  const { code, ...input } = publicBookingInput.parse(await req.json());
  const result = await createPublicReservation(
    slug,
    async () => { if (!(await verifyOtp(input.guestPhone, code, "RESERVE"))) throw ApiError.badRequest("That code is wrong or has expired. Request a new one."); },
    input,
  );
  return Response.json(result, { status: 201 });
});
