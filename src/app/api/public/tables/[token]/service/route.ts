import { serviceRequestInput } from "@/schemas/order";
import { publicRoute } from "@/server/http";
import { requestService } from "@/server/platform/ordering";

/** "Call the waiter" / "Request the bill". */
export const POST = publicRoute({ name: "table-service", limit: 10, windowSec: 60 }, async (req, ctx: RouteContext<"/api/public/tables/[token]/service">) => {
  const { token } = await ctx.params;
  const { type } = serviceRequestInput.parse(await req.json());
  return Response.json(await requestService(token, type), { status: 201, headers: { "Cache-Control": "no-store" } });
});
