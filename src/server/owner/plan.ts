import { hasUpiAddon, UPI_ADDON } from "@/lib/addons";
import { limitProblem, planState, type LimitKind } from "@/lib/plan-rules";
import { db } from "@/server/db/client";
import { ApiError } from "@/server/http";

/** The café's current subscription (tenant context required). */
export async function currentSubscription() {
  return db.subscription.findFirst({ where: { status: { not: "CANCELLED" } }, orderBy: { createdAt: "desc" }, include: { plan: true } });
}

const countFor: Record<LimitKind, () => Promise<number>> = {
  tables: () => db.table.count({ where: { deletedAt: null } }),
  menuItems: () => db.menuItem.count({ where: { deletedAt: null } }),
  staff: () => db.user.count({ where: { deletedAt: null, role: { not: "OWNER" } } }),
};

/** Refuse to create more than the plan allows. Cafés without a subscription record are not limited. */
export async function assertWithinPlan(kind: LimitKind, adding = 1) {
  const sub = await currentSubscription();
  if (!sub) return;
  if (planState(sub).state === "expired") throw ApiError.conflict("Your subscription has expired. Renew it to add more.");
  const max = { tables: sub.plan.maxTables, menuItems: sub.plan.maxMenuItems, staff: sub.plan.maxStaff }[kind];
  const problem = limitProblem(kind, await countFor[kind](), adding, max);
  if (problem) throw ApiError.conflict(problem);
}

export async function planOverview() {
  const sub = await currentSubscription();
  const [tables, menuItems, staff, plans, invoices, cafe] = await Promise.all([
    countFor.tables(),
    countFor.menuItems(),
    countFor.staff(),
    db.plan.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } }),
    db.invoice.findMany({ orderBy: { issuedAt: "desc" }, take: 24 }),
    db.cafe.findFirstOrThrow({ select: { featureFlags: true } }),
  ]);
  return {
    subscription: sub ? { plan: sub.plan.name, planCode: sub.plan.code, expiresAt: sub.expiresAt.toISOString(), ...planState(sub) } : null,
    usage: sub
      ? [
          { label: "Tables", used: tables, max: sub.plan.maxTables },
          { label: "Menu items", used: menuItems, max: sub.plan.maxMenuItems },
          { label: "Staff accounts", used: staff, max: sub.plan.maxStaff },
        ]
      : [],
    plans: plans.map((p) => ({ code: p.code, name: p.name, pricePaise: p.pricePaise, intervalDays: p.intervalDays, maxTables: p.maxTables, maxStaff: p.maxStaff, maxMenuItems: p.maxMenuItems })),
    addon: { ...UPI_ADDON, on: hasUpiAddon(cafe.featureFlags) },
    invoices: invoices.map((i) => ({ id: i.id, number: i.number, totalPaise: i.amountPaise + i.taxPaise, status: i.status, issuedAt: i.issuedAt.toISOString() })),
  };
}
