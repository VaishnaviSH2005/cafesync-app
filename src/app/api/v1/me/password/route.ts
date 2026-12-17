import { passwordChange } from "@/schemas/team";
import { withAuth } from "@/server/auth/guard";
import { ApiError, enforceRateLimit } from "@/server/http";
import { changeOwnPassword } from "@/server/owner/staff";

export const POST = withAuth({}, async ({ req, principal }) => {
  if (principal.impersonation) throw ApiError.forbidden("You can't change a password while viewing as the owner");
  enforceRateLimit(`pw:${principal.userId}`, 5, 300);
  const { current, next } = passwordChange.parse(await req.json());
  await changeOwnPassword(principal.userId, current, next);
  return Response.json({ ok: true });
});
