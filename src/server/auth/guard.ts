import type { NextRequest } from "next/server";
import { auth } from "./index";
import { readImpersonation } from "./impersonation";
import { loadPrincipal, type Principal } from "./principal";
import type { Permission } from "./permissions";
import { runWithTenant } from "@/server/db/context";
import { ApiError, assertSameOrigin, errorResponse } from "@/server/http";

/** Resolve the current principal from the session cookie, or null. */
export async function getPrincipal(): Promise<Principal | null> {
  const session = await auth();
  if (!session?.user?.id) return null;
  // Only SUPER_ADMIN sessions may carry impersonation, and the cookie must be bound to this very user.
  const imp = session.user.role === "SUPER_ADMIN" ? await readImpersonation(session.user.id) : undefined;
  return loadPrincipal(session.user.id, session.tv, imp);
}

export interface GuardOptions {
  /** Require ANY of these permissions. Omit for "any signed-in user". */
  permission?: Permission | readonly Permission[];
  /** Only SUPER_ADMIN (not impersonating). */
  platform?: boolean;
  /** Allow cafes still PENDING/REJECTED (e.g. the registration status page). Default: APPROVED only. */
  allowUnapproved?: boolean;
}

export interface GuardedContext<P> {
  principal: Principal;
  req: NextRequest;
  params: P;
}

/**
 * Wrap a route handler with authentication, authorization, CSRF defence, tenant context
 * and uniform error handling. All authorization is decided here, server-side.
 */
export function withAuth<P = Record<string, never>>(
  opts: GuardOptions,
  handler: (ctx: GuardedContext<P>) => Promise<Response>,
) {
  return async (req: NextRequest, routeCtx?: { params: Promise<P> }): Promise<Response> => {
    try {
      assertSameOrigin(req);
      const principal = await getPrincipal();
      if (!principal) throw ApiError.unauthorized();

      if (opts.platform) {
        if (principal.role !== "SUPER_ADMIN" || principal.impersonation) throw ApiError.forbidden();
      }
      if (opts.permission) {
        const needed = Array.isArray(opts.permission) ? opts.permission : [opts.permission as Permission];
        // The principal's own set: it already has anything the platform switched off for this café taken away.
        if (!needed.some((p) => principal.permissions.has(p))) throw ApiError.forbidden();
      }

      const params = (routeCtx ? await routeCtx.params : {}) as P;

      if (opts.platform && !principal.cafeId) return await handler({ principal, req, params });

      if (!principal.cafeId) throw ApiError.forbidden("No cafe is associated with this account");
      if (!opts.allowUnapproved && principal.cafeStatus !== "APPROVED") {
        throw ApiError.forbidden("This cafe is not active yet");
      }

      return await runWithTenant(
        { cafeId: principal.cafeId, actorType: "user", actorId: principal.userId },
        () => handler({ principal, req, params }),
      );
    } catch (err) {
      return errorResponse(err);
    }
  };
}
