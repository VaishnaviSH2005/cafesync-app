import { ApiError, publicRoute } from "@/server/http";
import { scanTable } from "@/server/platform/ordering";

/** What a diner sees after scanning a table's QR code. */
export const GET = publicRoute({ name: "table-scan", limit: 120, windowSec: 60 }, async (_req, ctx: RouteContext<"/api/public/tables/[token]">) => {
  const { token } = await ctx.params;
  try {
    return Response.json(await scanTable(token), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    throw e instanceof ApiError ? e : ApiError.notFound("This QR code isn't active");
  }
});
