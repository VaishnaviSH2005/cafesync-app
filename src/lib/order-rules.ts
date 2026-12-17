/** Pure order rules — shared by the server, the kitchen screen and the unit tests. */

export type OrderStatus = "PENDING_CONFIRMATION" | "NEW" | "PREPARING" | "READY" | "SERVED" | "CANCELLED";
export type OrderAction = "accept" | "start" | "ready" | "serve" | "cancel";

/** status → action → next status. Anything not listed is refused. */
export const ORDER_FLOW: Record<OrderStatus, Partial<Record<OrderAction, OrderStatus>>> = {
  PENDING_CONFIRMATION: { accept: "NEW", cancel: "CANCELLED" },
  NEW: { start: "PREPARING", ready: "READY", cancel: "CANCELLED" },
  PREPARING: { ready: "READY", cancel: "CANCELLED" },
  READY: { serve: "SERVED", cancel: "CANCELLED" },
  SERVED: {},
  CANCELLED: {},
};

/** Permission that unlocks each action (any one is enough). */
export const ACTION_PERMISSIONS: Record<OrderAction, readonly string[]> = {
  accept: ["orders.manage"],
  start: ["kds.use", "orders.manage"],
  ready: ["kds.use", "orders.manage"],
  serve: ["orders.manage"],
  cancel: ["orders.cancel"],
};

export const ACTIVE_STATUSES: readonly OrderStatus[] = ["PENDING_CONFIRMATION", "NEW", "PREPARING", "READY"];
export const isActive = (s: string) => (ACTIVE_STATUSES as readonly string[]).includes(s);

export const nextStatus = (from: OrderStatus, action: OrderAction): OrderStatus | null => ORDER_FLOW[from]?.[action] ?? null;
export const availableOrderActions = (from: OrderStatus): OrderAction[] => Object.keys(ORDER_FLOW[from] ?? {}) as OrderAction[];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING_CONFIRMATION: "Waiting for the café",
  NEW: "Order received",
  PREPARING: "Being prepared",
  READY: "Ready",
  SERVED: "Served",
  CANCELLED: "Cancelled",
};

/** (base or variant price + selected add-ons) × quantity. Everything in paise. */
export function lineTotal(unitPaise: number, modifierPaise: readonly number[], quantity: number): { modifiersPaise: number; lineTotalPaise: number } {
  const modifiersPaise = modifierPaise.reduce((s, p) => s + p, 0);
  return { modifiersPaise, lineTotalPaise: (unitPaise + modifiersPaise) * quantity };
}

export interface GroupRule { name: string; minSelect: number; maxSelect: number }

/** Returns a human message when the selection breaks a group's min/max, else null. */
export function checkGroupSelection(group: GroupRule, selected: number): string | null {
  if (selected < group.minSelect) return group.minSelect === 1 ? `Please choose an option for “${group.name}”` : `Choose at least ${group.minSelect} for “${group.name}”`;
  if (selected > group.maxSelect) return `Choose at most ${group.maxSelect} for “${group.name}”`;
  return null;
}

/** Minutes since a timestamp, never negative (clock skew). */
export const minutesSince = (from: Date | string, now = Date.now()) => Math.max(0, Math.floor((now - new Date(from).getTime()) / 60_000));
