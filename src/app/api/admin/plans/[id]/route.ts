import { z } from "zod";
import { planInput } from "@/schemas/team";
import { actorFrom } from "@/server/http";
import { withAuth } from "@/server/auth/guard";
import { savePlan } from "@/server/platform/operations";

export const PUT = withAuth<{ id: string }>({ platform: true }, async ({ req, params, principal }) =>
  Response.json(await savePlan(planInput.parse(await req.json()), actorFrom(principal, req), z.uuid().parse(params.id))));
