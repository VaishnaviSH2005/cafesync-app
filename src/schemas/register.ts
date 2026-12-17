import { z } from "zod";
import { normalizeIndianPhone } from "@/lib/phone";
import { passwordSchema } from "./auth";

// ── Indian business identifiers ─────────────────────────────────────────────
export const FSSAI_RE = /^\d{14}$/;
export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;
/** Davangere district PINs all start 577 (Davangere 577001-6, Harihar 577601, Channagiri 577213…). */
export const PINCODE_RE = /^577\d{3}$/;

export const phone = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const n = normalizeIndianPhone(v);
    if (!n) ctx.addIssue({ code: "custom", message: "Enter a valid 10-digit Indian mobile number" });
    return n ?? v;
  });

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

const optionalUrl = z
  .string()
  .trim()
  .max(200)
  .optional()
  .transform((v) => (v ? v : undefined))
  .refine((v) => !v || /^https?:\/\/[^\s]+\.[^\s]+$/i.test(v), "Enter a full link starting with https://");

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
export const hoursSchema = z.object(
  Object.fromEntries(DAYS.map((d) => [d, z.object({ closed: z.boolean(), open: hhmm, close: hhmm })])) as Record<
    (typeof DAYS)[number],
    z.ZodObject<{ closed: z.ZodBoolean; open: typeof hhmm; close: typeof hhmm }>
  >,
);

export const CUISINES = [
  "South Indian", "North Karnataka", "North Indian", "Chinese", "Biryani", "Tiffin", "Bakery & Desserts",
  "Beverages & Juices", "Fast Food", "Street Food", "Continental", "Multi-cuisine",
] as const;

// ── Steps ───────────────────────────────────────────────────────────────────
export const ownerStepSchema = z.object({
  ownerName: z.string().trim().min(2, "Enter your full name").max(80),
  ownerPhone: phone,
  ownerEmail: z.string().trim().toLowerCase().email("Enter a valid email").max(254),
});

export const cafeStepSchema = z.object({
  name: z.string().trim().min(2, "Enter your café's name").max(80),
  tagline: optionalText(120),
  cuisines: z.array(z.string()).min(1, "Pick at least one cuisine").max(8, "Pick up to 8"),
  logoKey: z.string().min(1, "Upload your logo"),
  coverKey: z.string().optional(),
  pincode: z.string().trim().regex(PINCODE_RE, "Enter a Davangere-area PIN code (starts with 577)"),
  locality: z.string().trim().min(2, "Enter the locality / area").max(80),
  landmark: optionalText(100),
  addressLine: z.string().trim().min(5, "Enter the street address").max(200),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  phones: z.array(phone).min(1, "Add a contact number").max(3),
  instagram: optionalText(60),
  facebook: optionalText(100),
  website: optionalUrl,
  openingHours: hoursSchema,
});

export const legalStepSchema = z.object({
  fssai: z.string().trim().regex(FSSAI_RE, "FSSAI licence number is 14 digits"),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => !v || GSTIN_RE.test(v), "That doesn't look like a valid GSTIN"),
  pan: z.string().trim().toUpperCase().regex(PAN_RE, "PAN looks like ABCDE1234F"),
  tradeLicenceKey: z.string().min(1, "Upload your trade licence"),
  idProofKey: z.string().min(1, "Upload an ID proof of the owner"),
});

export const opsStepSchema = z.object({
  tableCount: z.number().int().min(1, "At least 1 table").max(100),
  services: z.array(z.enum(["DINE_IN", "TAKEAWAY"])).min(1, "Pick at least one service"),
  gstInclusive: z.boolean(),
  /** Percent, 0–20 in 0.5 steps. Stored as basis points. */
  serviceChargePct: z.number().min(0).max(20).multipleOf(0.5),
  printerType: z.enum(["THERMAL_80", "THERMAL_58", "A4"]),
});

/** Everything that can be autosaved (no password, ever). */
export const draftSchema = ownerStepSchema.and(cafeStepSchema).and(legalStepSchema).and(opsStepSchema);
export type RegistrationData = z.input<typeof draftSchema>;

/** Final submission. */
export const submitSchema = z
  .object({
    password: passwordSchema,
    acceptTerms: z.literal(true, { error: "Please accept the terms to continue" }),
  })
  .and(draftSchema);

export const steps = [
  { id: "owner", title: "You", schema: ownerStepSchema },
  { id: "cafe", title: "Your café", schema: cafeStepSchema },
  { id: "legal", title: "Legal", schema: legalStepSchema },
  { id: "ops", title: "Operations", schema: opsStepSchema },
] as const;

export const defaultHours = Object.fromEntries(
  DAYS.map((d) => [d, { closed: false, open: "08:00", close: "22:00" }]),
) as RegistrationData["openingHours"];

export const emptyDraft: Partial<RegistrationData> = {
  ownerName: "", ownerPhone: "", ownerEmail: "",
  name: "", tagline: "", cuisines: [], pincode: "", locality: "", landmark: "", addressLine: "",
  phones: [], instagram: "", facebook: "", website: "", openingHours: defaultHours,
  fssai: "", gstin: "", pan: "",
  tableCount: 8, services: ["DINE_IN"], gstInclusive: true, serviceChargePct: 0, printerType: "THERMAL_80",
};
