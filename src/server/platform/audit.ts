import type { Role } from "@/generated/prisma/enums";
import { adminDb } from "@/server/db/client";

export interface AuditEntry {
  action: string; // "cafe.approve", "cafe.suspend", "impersonation.start"…
  actorId?: string | null;
  actorRole?: Role | null;
  cafeId?: string | null;
  entity?: string;
  entityId?: string;
  impersonatedBy?: string | null;
  meta?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
}

/** Append to the audit trail. Failures must never be silent for sensitive admin actions, so this throws. */
export async function writeAudit(e: AuditEntry, client: Pick<typeof adminDb, "auditLog"> = adminDb) {
  await client.auditLog.create({
    data: {
      action: e.action,
      actorId: e.actorId ?? null,
      actorRole: e.actorRole ?? null,
      cafeId: e.cafeId ?? null,
      entity: e.entity,
      entityId: e.entityId,
      impersonatedBy: e.impersonatedBy ?? null,
      meta: (e.meta ?? {}) as object,
      ip: e.ip ?? null,
      userAgent: e.userAgent?.slice(0, 300) ?? null,
    },
  });
}
