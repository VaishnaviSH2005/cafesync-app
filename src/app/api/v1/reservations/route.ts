import { z } from "zod";
import { bookingInput } from "@/schemas/reservation";
import { withAuth } from "@/server/auth/guard";
import { listReservations } from "@/server/owner/reservations";
import { createStaffReservation } from "@/server/platform/public-cafe";

const q = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), status: z.enum(["PENDING", "CONFIRMED", "DECLINED", "CANCELLED", "SEATED", "NO_SHOW", "COMPLETED"]).optional() });

export const GET = withAuth({ permission: "reservations.manage" }, async ({ req }) =>
  Response.json(await listReservations(q.parse(Object.fromEntries(req.nextUrl.searchParams)))));

/** Staff entering a phone / walk-in booking. */
export const POST = withAuth({ permission: "reservations.manage" }, async ({ req, principal }) => {
  const r = await createStaffReservation(principal.cafeId!, bookingInput.parse(await req.json()));
  return Response.json({ id: r.id, status: r.status }, { status: 201 });
});
