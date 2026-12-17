import { z } from "zod";
import { flagsInput } from "@/schemas/team";
import { actorFrom } from "@/server/http";
import { withAuth } from "@/server/auth/guard";
import { setFlags } from "@/server/platform/operations";

export const PUT = withAuth<{ id: string }>({ platform: true }, async ({ req, params, principal }) =>
  Response.json(await setFlags(z.uuid().parse(params.id), flagsInput.parse(await req.json()), actorFrom(principal, req))));
