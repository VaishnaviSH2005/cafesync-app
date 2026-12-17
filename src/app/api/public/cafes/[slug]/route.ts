import { availabilityQuery } from "@/schemas/reservation";
import { ApiError, publicRoute } from "@/server/http";
import { publicCafePage } from "@/server/platform/public-cafe";

/** The public café page: profile, photos, floor plan, digital menu, and (with date/time/party) which tables are free. */
export const GET = publicRoute({ name: "cafe-page", limit: 120, windowSec: 60 }, async (req, ctx: RouteContext<"/api/public/cafes/[slug]">) => {
  const { slug } = await ctx.params;
  const qp = Object.fromEntries(req.nextUrl.searchParams);
  const slot = qp.date && qp.time ? availabilityQuery.parse(qp) : undefined;
  const page = await publicCafePage(slug, slot);
  if (!page) throw ApiError.notFound("Café not found");
  return Response.json(page, { headers: { "Cache-Control": "no-store" } });
});
