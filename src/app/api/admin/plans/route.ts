import { planInput } from "@/schemas/team";
import { actorFrom } from "@/server/http";
import { withAuth } from "@/server/auth/guard";
import { listPlans, savePlan } from "@/server/platform/operations";

export const GET = withAuth({ platform: true }, async () => Response.json({ plans: await listPlans() }));
export const POST = withAuth({ platform: true }, async ({ req, principal }) =>
  Response.json(await savePlan(planInput.parse(await req.json()), actorFrom(principal, req)), { status: 201 }));
