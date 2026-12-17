import { adminDb } from "@/server/db/client";

/** Platform-wide count of cafes per status (Super Admin only; bypasses tenancy by design). */
export async function cafeStatusCounts() {
  const groups = await adminDb.cafe.groupBy({ by: ["status"], where: { deletedAt: null }, _count: { _all: true } });
  const out: Record<string, number> = { PENDING: 0, APPROVED: 0, REJECTED: 0, SUSPENDED: 0 };
  for (const g of groups) if (g.status in out) out[g.status] = g._count._all;
  return out;
}
