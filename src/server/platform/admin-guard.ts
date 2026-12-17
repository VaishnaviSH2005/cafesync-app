import { headers } from "next/headers";
import { getPrincipal } from "@/server/auth/guard";
import { ApiError } from "@/server/http";
import type { Actor } from "./cafes";

/**
 * Gate for Super Admin server actions: real SUPER_ADMIN (not an impersonating session) holding the
 * platform permission. Returns the actor info used for audit entries.
 */
export async function requireSuperAdmin(permission: "platform.cafes.manage" | "platform.audit.view" = "platform.cafes.manage"): Promise<Actor> {
  const p = await getPrincipal();
  if (!p) throw ApiError.unauthorized();
  if (p.role !== "SUPER_ADMIN" || p.impersonation || !p.permissions.has(permission)) throw ApiError.forbidden();
  const h = await headers();
  return {
    userId: p.userId,
    role: p.role,
    ip: h.get("x-forwarded-for")?.split(",")[0]?.trim(),
    userAgent: h.get("user-agent") ?? undefined,
  };
}
