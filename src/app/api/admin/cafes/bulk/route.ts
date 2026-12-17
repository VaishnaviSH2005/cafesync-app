import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { actorFrom } from "@/server/http";
import { bulkTransition } from "@/server/platform/cafes";

const body = z.object({
  ids: z.array(z.uuid()).min(1).max(100),
  action: z.enum(["approve", "reject", "suspend", "reactivate"]),
  reason: z.string().trim().min(5).max(500).optional(),
});

/** Per-café results: a failure on one never aborts the rest. */
export const POST = withAuth({ platform: true, permission: "platform.cafes.manage" }, async ({ principal, req }) => {
  const { ids, action, reason } = body.parse(await req.json());
  return Response.json(await bulkTransition(ids, action, actorFrom(principal, req), reason));
});
