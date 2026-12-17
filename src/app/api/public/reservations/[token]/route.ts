import { ApiError, publicRoute } from "@/server/http";
import { reservationByToken } from "@/server/platform/public-cafe";

/** "Manage my booking": the secret token in the link is the only credential. */
export const GET = publicRoute({ name: "reservation-view", limit: 60, windowSec: 60 }, async (_req, ctx: RouteContext<"/api/public/reservations/[token]">) => {
  const { token } = await ctx.params;
  const r = await reservationByToken(token);
  if (!r) throw ApiError.notFound("Booking not found");
  return Response.json({
    status: r.status, guestName: r.guestName, partySize: r.partySize, startsAt: r.startsAt, endsAt: r.endsAt, note: r.note, declineReason: r.declineReason,
    table: { number: r.table.number, label: r.table.label }, cafe: { name: r.cafe.name, slug: r.cafe.slug, phones: r.cafe.phones, address: `${r.cafe.addressLine}, ${r.cafe.locality}` },
  }, { headers: { "Cache-Control": "no-store" } });
});
