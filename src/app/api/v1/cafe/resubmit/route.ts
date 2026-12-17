import { withAuth } from "@/server/auth/guard";
import { actorFrom, ApiError } from "@/server/http";
import { resubmitCafe } from "@/server/platform/resubmit";

/** Owner of a REJECTED café sends corrected details back to the review queue. */
export const POST = withAuth({ allowUnapproved: true }, async ({ principal, req }) => {
  if (principal.role !== "OWNER" || !principal.cafeId || principal.impersonation) throw ApiError.forbidden("Only the café owner can resubmit");
  return Response.json(await resubmitCafe(principal.cafeId, actorFrom(principal, req), await req.json()));
});
