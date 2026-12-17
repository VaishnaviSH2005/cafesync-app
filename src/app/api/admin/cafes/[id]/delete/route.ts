import { z } from "zod";
import { actorFrom } from "@/server/http";
import { withAuth } from "@/server/auth/guard";
import { deleteCafe } from "@/server/platform/operations";

export const POST = withAuth<{ id: string }>({ platform: true }, async ({ req, params, principal }) => {
  await deleteCafe(z.uuid().parse(params.id), actorFrom(principal, req));
  return Response.json({ ok: true });
});
