import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { startImpersonation } from "@/server/auth/impersonation";
import { actorFrom, ApiError } from "@/server/http";
import { resetOwnerPassword, transitionCafe } from "@/server/platform/cafes";

const body = z.object({ reason: z.string().trim().min(5).max(500).optional() }).default({});
const TRANSITION = { approve: "approve", reject: "reject", suspend: "suspend", reactivate: "reactivate" } as const;

/** POST /api/admin/cafes/:id/{approve|reject|suspend|reactivate|reset-password|impersonate} */
export const POST = withAuth<{ id: string; action: string }>(
  { platform: true, permission: "platform.cafes.manage" },
  async ({ principal, req, params }) => {
    const id = z.uuid().safeParse(params.id);
    if (!id.success) throw ApiError.notFound("Café not found");
    const actor = actorFrom(principal, req);
    const { reason } = body.parse(await req.json().catch(() => ({})));

    if (params.action === "reset-password") return Response.json(await resetOwnerPassword(id.data, actor));
    if (params.action === "impersonate") {
      await startImpersonation(actor, id.data);
      return Response.json({ ok: true, redirect: "/dashboard" });
    }
    const t = TRANSITION[params.action as keyof typeof TRANSITION];
    if (!t) throw ApiError.notFound("Unknown action");
    return Response.json(await transitionCafe(id.data, t, actor, reason));
  },
);
