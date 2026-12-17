import { redirect } from "next/navigation";
import type { Role } from "@/generated/prisma/enums";
import { getPrincipal } from "./guard";
import type { Permission } from "./permissions";
import type { Principal } from "./principal";

/** Where a freshly signed-in principal should land. */
export function homeFor(p: Principal): string {
  if (p.role === "SUPER_ADMIN" && !p.impersonation) return "/admin";
  const kitchenOnly = p.permissions.has("kds.use") && !p.permissions.has("orders.manage");
  return kitchenOnly ? "/dashboard/kds" : "/dashboard";
}

/**
 * Server-component guard. Redirects instead of rendering when the viewer shouldn't be here.
 * (Always re-checked server-side; the proxy's cookie check is only a fast pre-filter.)
 */
export async function requirePage(opts: { roles?: readonly Role[]; /** Any one of these is enough. */ permission?: Permission | readonly Permission[] } = {}): Promise<Principal> {
  const principal = await getPrincipal();
  if (!principal) redirect("/login");
  if (opts.roles && !opts.roles.includes(principal.role)) redirect(homeFor(principal));
  if (opts.permission) {
    const any = Array.isArray(opts.permission) ? opts.permission : [opts.permission as Permission];
    if (!any.some((x) => principal.permissions.has(x))) redirect(homeFor(principal));
  }
  return principal;
}
