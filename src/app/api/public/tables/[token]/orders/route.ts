import { placeOrderInput } from "@/schemas/order";
import { publicRoute } from "@/server/http";
import { placeCustomerOrder, tableOrders } from "@/server/platform/ordering";

const NO_STORE = { "Cache-Control": "no-store" };

/** A diner places an order from the QR page. Prices are never read from the request. */
export const POST = publicRoute({ name: "table-order", limit: 20, windowSec: 60 }, async (req, ctx: RouteContext<"/api/public/tables/[token]/orders">) => {
  const { token } = await ctx.params;
  const r = await placeCustomerOrder(token, placeOrderInput.parse(await req.json()));
  return Response.json(r, { status: r.replay ? 200 : 201, headers: NO_STORE });
});

/** Everything ordered at this table during the current visit. */
export const GET = publicRoute({ name: "table-orders", limit: 120, windowSec: 60 }, async (_req, ctx: RouteContext<"/api/public/tables/[token]/orders">) => {
  const { token } = await ctx.params;
  return Response.json(await tableOrders(token), { headers: NO_STORE });
});
