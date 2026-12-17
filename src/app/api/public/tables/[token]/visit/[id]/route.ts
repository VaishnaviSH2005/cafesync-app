import { z } from "zod";
import { publicRoute } from "@/server/http";
import { visitStatus } from "@/server/platform/guest-pay";

export const GET = publicRoute({ name: "table-visit", limit: 60, windowSec: 60 }, async (_req, ctx: RouteContext<"/api/public/tables/[token]/visit/[id]">) => {
  const { token, id } = await ctx.params;
  return Response.json(await visitStatus(token, z.uuid().parse(id)), { headers: { "Cache-Control": "no-store" } });
});
