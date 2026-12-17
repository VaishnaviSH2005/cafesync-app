import { z } from "zod";
import { optionalPhone } from "@/schemas/billing";
import { PERMISSIONS } from "@/server/auth/permissions";

const text = (max: number) => z.string().trim().max(max);

export const staffInput = z.object({
  name: text(60).min(2, "Enter their name"),
  email: z.email("Enter a valid email").trim().toLowerCase().max(120),
  phone: optionalPhone,
  role: z.enum(["MANAGER", "STAFF"]).default("STAFF"),
  preset: z.enum(["CASHIER", "WAITER", "KITCHEN", "CUSTOM"]).default("WAITER"),
  permissions: z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length).default([]),
});
export type StaffInput = z.output<typeof staffInput>;

export const staffPatch = z.object({
  name: text(60).min(2).optional(),
  role: z.enum(["MANAGER", "STAFF"]).optional(),
  preset: z.enum(["CASHIER", "WAITER", "KITCHEN", "CUSTOM"]).optional(),
  permissions: z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length).optional(),
  isActive: z.boolean().optional(),
});
export type StaffPatch = z.output<typeof staffPatch>;

export const passwordChange = z.object({ current: z.string().min(1).max(200), next: z.string().min(8, "Use at least 8 characters").max(200) });

export const shiftInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), openingCashPaise: z.number().int().min(0).max(100_000_000).default(0) }),
  z.object({ action: z.literal("end"), closingCashPaise: z.number().int().min(0).max(100_000_000).optional(), note: text(200).optional() }),
]);

export const ticketInput = z.object({ subject: text(100).min(3, "Add a subject"), body: text(2000).min(3, "Describe the problem") });
export const ticketReply = z.object({ body: text(2000).min(1), status: z.enum(["OPEN", "PENDING", "RESOLVED", "CLOSED"]).optional() });
export const feedbackInput = z.object({ visitId: z.uuid(), rating: z.number().int().min(1).max(5), comment: text(500).optional().transform((v) => v || null) });
export const feedbackReply = z.object({ reply: text(500).min(1) });

export const planInput = z.object({
  code: text(20).min(2).regex(/^[A-Z0-9_]+$/, "Capital letters, numbers and _ only"),
  name: text(40).min(2),
  pricePaise: z.number().int().min(0).max(100_000_000),
  intervalDays: z.number().int().min(1).max(730),
  trialDays: z.number().int().min(0).max(365).default(0),
  maxTables: z.number().int().min(1).max(1000),
  maxStaff: z.number().int().min(0).max(500),
  maxMenuItems: z.number().int().min(1).max(10_000),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(100).default(0),
});

export const subscriptionInput = z.object({
  planId: z.uuid(),
  days: z.number().int().min(1).max(1095),
  graceDays: z.number().int().min(0).max(90).default(3),
  /** Raise an invoice for this period. */
  invoice: z.boolean().default(true),
});

export const invoiceAction = z.object({ action: z.enum(["paid", "void"]) });
/** `upiPayments` is the paid UPI add-on; `invoice` (only when switching it on) also raises the add-on's invoice. */
export const flagsInput = z.object({ onlinePayments: z.boolean(), reservations: z.boolean(), ordering: z.boolean(), upiPayments: z.boolean(), guestPhone: z.boolean(), reports: z.boolean(), customers: z.boolean(), invoice: z.boolean() }).partial();
export const announcementInput = z.object({
  title: text(100).min(3),
  body: text(1000).min(3),
  expiresOn: z.iso.date().nullish(),
  plans: z.array(text(20)).max(10).default([]),
});
export const platformSettingsInput = z.object({
  name: text(60).min(2),
  supportEmail: z.union([z.email(), z.literal("")]),
  supportPhone: text(20),
  gstin: text(15),
  invoiceTaxBps: z.number().int().min(0).max(2800),
});
export type PlatformSettings = z.output<typeof platformSettingsInput>;
