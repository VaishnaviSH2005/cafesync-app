import { publicRoute } from "@/server/http";
import { cancelByToken } from "@/server/platform/public-cafe";

export const POST = publicRoute({ name: "reservation-cancel", limit: 20, windowSec: 3600 }, async (_req, ctx: RouteContext<"/api/public/reservations/[token]/cancel">) => {
  const { token } = await ctx.params;
  return Response.json(await cancelByToken(token));
});
