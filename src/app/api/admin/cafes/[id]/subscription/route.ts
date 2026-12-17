import { z } from "zod";
import { subscriptionInput } from "@/schemas/team";
import { actorFrom } from "@/server/http";
import { withAuth } from "@/server/auth/guard";
import { assignPlan, cafeSubscription } from "@/server/platform/operations";

export const GET = withAuth<{ id: string }>({ platform: true }, async ({ params }) => Response.json(await cafeSubscription(z.uuid().parse(params.id))));
export const POST = withAuth<{ id: string }>({ platform: true }, async ({ req, params, principal }) =>
  Response.json(await assignPlan(z.uuid().parse(params.id), subscriptionInput.parse(await req.json()), actorFrom(principal, req)), { status: 201 }));
