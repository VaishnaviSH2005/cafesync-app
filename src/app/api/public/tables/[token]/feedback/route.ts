import { feedbackInput } from "@/schemas/team";
import { publicRoute } from "@/server/http";
import { leaveFeedback } from "@/server/platform/ordering";

export const POST = publicRoute({ name: "table-feedback", limit: 5, windowSec: 60 }, async (req, ctx: RouteContext<"/api/public/tables/[token]/feedback">) => {
  const { token } = await ctx.params;
  return Response.json(await leaveFeedback(token, feedbackInput.parse(await req.json())), { status: 201 });
});
