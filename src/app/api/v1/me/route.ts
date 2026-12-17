import { withAuth } from "@/server/auth/guard";

/** Who am I? Useful for clients, and the canonical example of a guarded route. */
export const GET = withAuth({ allowUnapproved: true }, async ({ principal }) =>
  Response.json({
    id: principal.userId,
    name: principal.name,
    role: principal.role,
    cafeId: principal.cafeId,
    cafeStatus: principal.cafeStatus,
    permissions: [...principal.permissions],
    impersonating: !!principal.impersonation,
  }),
);
