import { z } from "zod";
import { reservationAction } from "@/schemas/reservation";
import { withAuth } from "@/server/auth/guard";
import { ApiError } from "@/server/http";
import { actOnReservation } from "@/server/owner/reservations";

export const PATCH = withAuth<{ id: string }>({ permission: "reservations.manage" }, async ({ req, params }) => {
  const id = z.uuid().safeParse(params.id);
  if (!id.success) throw ApiError.notFound("Reservation not found");
  const { action, reason } = reservationAction.parse(await req.json());
  return Response.json(await actOnReservation(id.data, action, reason));
});
