import { ApiError, publicRoute } from "@/server/http";
import { tableVersion } from "@/server/platform/ordering";
import { sseResponse } from "@/server/realtime";

export const dynamic = "force-dynamic";

/** Live "your order changed" signal for the diner's phone. */
export const GET = publicRoute({ name: "table-stream", limit: 30, windowSec: 60 }, async (req, ctx: RouteContext<"/api/public/tables/[token]/stream">) => {
  const { token } = await ctx.params;
  await tableVersion(token).catch(() => { throw ApiError.notFound("This QR code isn't active"); });
  return sseResponse(req, () => tableVersion(token));
});
