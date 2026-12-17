/** Where a subscription stands today. Derived from dates so nothing needs a nightly job to expire it. */
export type PlanState = "none" | "trialing" | "active" | "grace" | "expired";

export interface SubscriptionLike { status: "TRIALING" | "ACTIVE" | "GRACE" | "EXPIRED" | "CANCELLED"; expiresAt: Date; graceDays: number }

const DAY = 86_400_000;

export function planState(sub: SubscriptionLike | null | undefined, now = new Date()): { state: PlanState; daysLeft: number } {
  if (!sub) return { state: "none", daysLeft: 0 };
  const left = Math.ceil((sub.expiresAt.getTime() - now.getTime()) / DAY);
  if (sub.status === "CANCELLED" || sub.status === "EXPIRED") return { state: "expired", daysLeft: 0 };
  if (left > 0) return { state: sub.status === "TRIALING" ? "trialing" : "active", daysLeft: left };
  const graceLeft = Math.ceil((sub.expiresAt.getTime() + sub.graceDays * DAY - now.getTime()) / DAY);
  return graceLeft > 0 ? { state: "grace", daysLeft: graceLeft } : { state: "expired", daysLeft: 0 };
}

export const LIMIT_LABEL = { tables: "tables", menuItems: "menu items", staff: "staff accounts" } as const;
export type LimitKind = keyof typeof LIMIT_LABEL;

/** Message when adding `adding` more would exceed the plan, else null. */
export function limitProblem(kind: LimitKind, current: number, adding: number, max: number): string | null {
  return current + adding > max ? `Your plan allows ${max} ${LIMIT_LABEL[kind]}. Upgrade your plan to add more.` : null;
}
