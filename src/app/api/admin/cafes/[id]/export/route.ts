import { z } from "zod";
import { actorFrom } from "@/server/http";
import { withAuth } from "@/server/auth/guard";
import { exportCafe } from "@/server/platform/operations";

export const GET = withAuth<{ id: string }>({ platform: true }, async ({ req, params, principal }) => {
  const id = z.uuid().parse(params.id);
  return Response.json(await exportCafe(id, actorFrom(principal, req)), { headers: { "Content-Disposition": `attachment; filename="cafe-${id}.json"`, "Cache-Control": "no-store" } });
});
