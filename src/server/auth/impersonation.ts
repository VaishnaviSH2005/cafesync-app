import { cookies } from "next/headers";
import { adminDb } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { writeAudit } from "@/server/platform/audit";
import { signToken, verifyToken } from "@/server/security/signed";

const COOKIE = "cafeos_imp";
const TTL_SEC = 2 * 3600;

interface Payload {
  admin: string; // the SUPER_ADMIN user id this cookie belongs to
  cafe: string;
}

/**
 * "View as owner". The cookie is HMAC-signed and bound to the admin's user id, so it can't be
 * forged, replayed by another account, or set from the browser. Start/stop are audited.
 */
export async function startImpersonation(admin: { userId: string; ip?: string; userAgent?: string }, cafeId: string) {
  const cafe = await adminDb.cafe.findFirst({ where: { id: cafeId, deletedAt: null }, select: { id: true, name: true } });
  if (!cafe) throw ApiError.notFound("Café not found");
  await writeAudit({
    action: "impersonation.start", actorId: admin.userId, actorRole: "SUPER_ADMIN", cafeId, entity: "Cafe", entityId: cafeId,
    meta: { cafe: cafe.name }, ip: admin.ip, userAgent: admin.userAgent,
  });
  (await cookies()).set(COOKIE, signToken<Payload>({ admin: admin.userId, cafe: cafeId }, TTL_SEC), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: TTL_SEC,
  });
}

export async function stopImpersonation(admin: { userId: string; ip?: string; userAgent?: string }) {
  const jar = await cookies();
  const current = verifyToken<Payload>(jar.get(COOKIE)?.value);
  jar.delete(COOKIE);
  if (current && current.admin === admin.userId) {
    await writeAudit({
      action: "impersonation.stop", actorId: admin.userId, actorRole: "SUPER_ADMIN", cafeId: current.cafe,
      entity: "Cafe", entityId: current.cafe, ip: admin.ip, userAgent: admin.userAgent,
    });
  }
}

/** The cafe being impersonated by `sessionUserId`, if the cookie is valid and belongs to them. */
export async function readImpersonation(sessionUserId: string): Promise<string | undefined> {
  const payload = verifyToken<Payload>((await cookies()).get(COOKIE)?.value);
  return payload && payload.admin === sessionUserId ? payload.cafe : undefined;
}
