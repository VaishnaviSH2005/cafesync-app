import { z } from "zod";
import { actorFrom } from "@/server/http";
import { withAuth } from "@/server/auth/guard";
import { deleteAnnouncement } from "@/server/platform/operations";

export const DELETE = withAuth<{ id: string }>({ platform: true }, async ({ req, params, principal }) => {
  await deleteAnnouncement(z.uuid().parse(params.id), actorFrom(principal, req));
  return Response.json({ ok: true });
});
