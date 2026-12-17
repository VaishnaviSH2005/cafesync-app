import type { Role, StaffPreset } from "@/generated/prisma/enums";

/**
 * Permission keys. Platform keys (`platform.*`) are only ever held by SUPER_ADMIN.
 * Cafe keys are granted by role (OWNER/MANAGER) or by the explicit list on a STAFF user.
 */
export const PERMISSIONS = [
  // Platform
  "platform.cafes.manage",
  "platform.plans.manage",
  "platform.settings.manage",
  "platform.support.manage",
  "platform.audit.view",
  // Cafe: configuration
  "cafe.settings.manage",
  "cafe.billing.manage", // subscription + payment keys
  "staff.manage",
  "menu.manage",
  "menu.availability", // mark sold out
  "tables.manage",
  "reservations.manage",
  // Cafe: operations
  "orders.view",
  "orders.manage", // edit items, move/merge, update status
  "orders.cancel",
  "kds.use",
  "billing.collect", // generate bill, take payment, print
  "billing.discount",
  "reports.view",
  "reports.own_shift",
  "customers.view",
  "feedback.reply",
  "support.tickets",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const CAFE_PERMISSIONS = PERMISSIONS.filter((p) => !p.startsWith("platform.")) as Permission[];
const PLATFORM_PERMISSIONS = PERMISSIONS.filter((p) => p.startsWith("platform.")) as Permission[];

/** Role → permissions (the documented role matrix, in code). */
export const ROLE_PERMISSIONS: Record<Exclude<Role, "STAFF">, readonly Permission[]> = {
  SUPER_ADMIN: [...PLATFORM_PERMISSIONS],
  OWNER: CAFE_PERMISSIONS,
  MANAGER: CAFE_PERMISSIONS.filter((p) => p !== "cafe.billing.manage" && p !== "cafe.settings.manage"),
};

/** Staff presets: starting points the owner can tweak per person. */
export const STAFF_PRESETS: Record<Exclude<StaffPreset, "CUSTOM">, { label: string; home: string; permissions: Permission[] }> = {
  CASHIER: {
    label: "Cashier",
    home: "/dashboard/orders",
    permissions: [
      "orders.view",
      "orders.manage",
      "orders.cancel",
      "billing.collect",
      "billing.discount",
      "menu.availability",
      "reports.own_shift",
      "customers.view",
      "reservations.manage",
    ],
  },
  WAITER: {
    label: "Waiter",
    home: "/dashboard/orders",
    permissions: ["orders.view", "orders.manage", "menu.availability", "reservations.manage"],
  },
  KITCHEN: {
    label: "Kitchen",
    home: "/dashboard/kds",
    permissions: ["kds.use", "orders.view", "menu.availability"],
  },
};

export interface PermissionSubject {
  role: Role;
  permissions?: readonly string[];
}

/** Effective permission set for a user. STAFF get only what is explicitly stored on them. */
export function effectivePermissions(subject: PermissionSubject): ReadonlySet<Permission> {
  if (subject.role === "STAFF") {
    const known = new Set<string>(PERMISSIONS);
    return new Set((subject.permissions ?? []).filter((p): p is Permission => known.has(p) && !p.startsWith("platform.")));
  }
  return new Set(ROLE_PERMISSIONS[subject.role]);
}

export function can(subject: PermissionSubject, permission: Permission): boolean {
  return effectivePermissions(subject).has(permission);
}

export function canAny(subject: PermissionSubject, permissions: readonly Permission[]): boolean {
  const set = effectivePermissions(subject);
  return permissions.some((p) => set.has(p));
}
