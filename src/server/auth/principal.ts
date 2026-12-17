import type { CafeStatus, Role } from "@/generated/prisma/enums";
import { withoutBlocked } from "@/lib/modules";
import { adminDb } from "@/server/db/client";
import { effectivePermissions, type Permission } from "./permissions";

/** The authenticated actor for a request, built from fresh DB state (never trusted from the JWT alone). */
export interface Principal {
  userId: string;
  name: string;
  email: string;
  role: Role;
  /** The cafe this request operates on. For SUPER_ADMIN this is null unless impersonating. */
  cafeId: string | null;
  cafeStatus: CafeStatus | null;
  permissions: ReadonlySet<Permission>;
  /** Set while a super admin is "viewing as owner". */
  impersonation?: { cafeId: string; byUserId: string };
}

const TTL_MS = 5_000;
// On globalThis: Next can bundle this file once per route, and a change made in one route must clear the others' copies too.
const g = globalThis as { __principalCache?: Map<string, { at: number; value: Principal | null }> };
const cache = (g.__principalCache ??= new Map());

/** Call after suspending a cafe / changing a user so the change is felt immediately. */
export function invalidatePrincipals(userId?: string) {
  if (userId) {
    for (const k of cache.keys()) if (k.startsWith(`${userId}:`)) cache.delete(k);
  } else {
    cache.clear();
  }
}

/**
 * Resolve a JWT subject into a Principal, rejecting deactivated users, stale token versions,
 * and users of suspended/deleted cafes. This is what makes "suspend instantly" real even though
 * sessions are stateless JWTs.
 */
export async function loadPrincipal(
  userId: string,
  tokenVersion: number,
  impersonateCafeId?: string,
): Promise<Principal | null> {
  const key = `${userId}:${tokenVersion}:${impersonateCafeId ?? ""}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  const value = await resolve(userId, tokenVersion, impersonateCafeId);
  cache.set(key, { at: Date.now(), value });
  return value;
}

async function resolve(userId: string, tokenVersion: number, impersonateCafeId?: string): Promise<Principal | null> {
  const user = await adminDb.user.findUnique({
    where: { id: userId },
    include: { cafe: { select: { status: true, deletedAt: true, featureFlags: true } } },
  });
  if (!user || user.deletedAt || !user.isActive || user.tokenVersion !== tokenVersion) return null;

  if (user.role === "SUPER_ADMIN") {
    if (!impersonateCafeId) {
      return {
        userId: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        cafeId: null,
        cafeStatus: null,
        permissions: effectivePermissions(user),
      };
    }
    const cafe = await adminDb.cafe.findFirst({
      where: { id: impersonateCafeId, deletedAt: null },
      select: { id: true, status: true, featureFlags: true },
    });
    if (!cafe) return null;
    // While impersonating, act with OWNER capabilities inside that single cafe.
    return {
      userId: user.id,
      name: user.name,
      email: user.email,
      role: "OWNER",
      cafeId: cafe.id,
      cafeStatus: cafe.status,
      permissions: withoutBlocked(effectivePermissions({ role: "OWNER" }), cafe.featureFlags),
      impersonation: { cafeId: cafe.id, byUserId: user.id },
    };
  }

  if (!user.cafeId || !user.cafe || user.cafe.deletedAt || user.cafe.status === "SUSPENDED") return null;

  return {
    userId: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    cafeId: user.cafeId,
    cafeStatus: user.cafe.status,
    // Whatever the platform has switched off for this café is gone for everybody in it.
    permissions: withoutBlocked(effectivePermissions(user), user.cafe.featureFlags),
  };
}
