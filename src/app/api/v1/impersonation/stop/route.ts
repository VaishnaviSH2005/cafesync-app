import { withAuth } from "@/server/auth/guard";
import { stopImpersonation } from "@/server/auth/impersonation";
import { ApiError, actorFrom } from "@/server/http";

/** Leave "view as owner". Callable only from an impersonating session. */
export const POST = withAuth({ allowUnapproved: true }, async ({ principal, req }) => {
  if (!principal.impersonation) throw ApiError.badRequest("Not impersonating");
  await stopImpersonation(actorFrom({ userId: principal.impersonation.byUserId, role: "SUPER_ADMIN" }, req));
  return Response.json({ ok: true, redirect: `/admin/cafes/${principal.impersonation.cafeId}` });
});
