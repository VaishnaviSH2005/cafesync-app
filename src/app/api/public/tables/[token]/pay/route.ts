import { publicRoute } from "@/server/http";
import { startOnlinePayment } from "@/server/platform/guest-pay";

export const POST = publicRoute({ name: "table-pay", limit: 10, windowSec: 60 }, async (_req, ctx: RouteContext<"/api/public/tables/[token]/pay">) => {
  const { token } = await ctx.params;
  return Response.json(await startOnlinePayment(token), { status: 201, headers: { "Cache-Control": "no-store" } });
});
