import type { Role } from "@/generated/prisma/enums";
import { db, type TenantTx } from "@/server/db/client";

/** Who did something inside a café. */
export interface Staff { userId: string; role: Role; name: string; impersonatedBy?: string | null }

export const staffFrom = (p: { userId: string; role: Role; name?: string | null; impersonation?: { byUserId: string } }): Staff => ({
  userId: p.userId,
  role: p.role,
  name: p.name ?? "Staff",
  impersonatedBy: p.impersonation?.byUserId ?? null,
});

/** Append to the café's activity log (append-only: the app role cannot edit or delete it). */
export async function logActivity(staff: Staff, action: string, entity: string, entityId: string, meta: Record<string, unknown> = {}, client: TenantTx | typeof db = db) {
  await (client as typeof db).auditLog.create({
    data: { action, entity, entityId, actorId: staff.userId, actorRole: staff.role, impersonatedBy: staff.impersonatedBy ?? null, meta: { by: staff.name, ...meta } },
  });
}
