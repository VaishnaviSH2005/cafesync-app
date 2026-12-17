import { publicRoute } from "@/server/http";
import { guestBill } from "@/server/platform/guest-pay";

export const GET = publicRoute({ name: "table-bill", limit: 90, windowSec: 60 }, async (_req, ctx: RouteContext<"/api/public/tables/[token]/bill">) => {
  const { token } = await ctx.params;
  return Response.json(await guestBill(token), { headers: { "Cache-Control": "no-store" } });
});
