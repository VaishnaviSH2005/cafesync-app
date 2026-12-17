import type { Permission } from "@/server/auth/permissions";

/**
 * What the platform can allow or block for each café. They are the switches in the admin's
 * "Permissions" section on a café's page. They live in `Cafe.featureFlags`.
 *
 * Some modules stop a guest-facing feature (ordering, booking, paying). Others take permissions away from
 * every user of the café, so the screen disappears from the menu and its API refuses, whoever asks.
 */
export interface CafeModule {
  key: string;
  label: string;
  hint: string;
  /** On unless the platform turns it off. Paid extras are the other way round: off until switched on. */
  defaultOn: boolean;
  /** Café permissions that stop working for everybody in the café while this module is off. */
  removes?: readonly Permission[];
}

export const CAFE_MODULES: readonly CafeModule[] = [
  { key: "ordering", label: "Order from the table (QR)", hint: "Guests scan the table QR and order. Off: they can only read the menu.", defaultOn: true },
  { key: "reservations", label: "Table reservations", hint: "Guests book a table from the café's page.", defaultOn: true },
  { key: "onlinePayments", label: "Online payments (Razorpay)", hint: "Guests pay the bill from their phone with the café's own Razorpay account.", defaultOn: true },
  { key: "upiPayments", label: "UPI payments", hint: "Paid add-on, ₹499 / 30 days. Guests pay straight to the café's UPI ID or scanner.", defaultOn: false },
  { key: "guestPhone", label: "Ask guests for a mobile number", hint: "The café can make guests enter their number after scanning.", defaultOn: true },
  { key: "reports", label: "Reports & analytics", hint: "Sales reports, today's numbers and CSV downloads.", defaultOn: true, removes: ["reports.view", "reports.own_shift"] },
  { key: "customers", label: "Guests, reviews & loyalty", hint: "The customer list, ratings and replies.", defaultOn: true, removes: ["customers.view", "feedback.reply"] },
];

export type ModuleKey = (typeof CAFE_MODULES)[number]["key"];

/** Is this module on for the café? `flags` is the café's raw feature-flag JSON. */
export function moduleOn(flags: unknown, key: ModuleKey): boolean {
  const value = (flags as Record<string, unknown> | null)?.[key];
  const m = CAFE_MODULES.find((x) => x.key === key);
  return m?.defaultOn === false ? value === true : value !== false;
}

/** Every module's state, for the admin screen. */
export const moduleStates = (flags: unknown) => Object.fromEntries(CAFE_MODULES.map((m) => [m.key, moduleOn(flags, m.key)])) as Record<ModuleKey, boolean>;

/** The permissions a user keeps once the café's switched-off modules are taken away. */
export function withoutBlocked<T extends string>(permissions: ReadonlySet<T>, flags: unknown): ReadonlySet<T> {
  const blocked = new Set<string>(CAFE_MODULES.filter((m) => !moduleOn(flags, m.key)).flatMap((m) => m.removes ?? []));
  return blocked.size ? new Set([...permissions].filter((p) => !blocked.has(p))) : permissions;
}
