import { z } from "zod";
import { normalizeIndianPhone } from "@/lib/phone";

const text = (max: number) => z.string().trim().max(max);
const paise = z.number().int().min(0).max(100_000_000);
const idem = z.string().min(8).max(64).regex(/^[\w-]+$/);

/** Optional mobile number, stored in +91 form. "" or null clears it. */
export const optionalPhone = z.string().trim().max(20).nullish().transform((v, ctx) => {
  if (v === undefined) return undefined;
  if (!v) return null;
  const n = normalizeIndianPhone(v);
  if (!n) { ctx.addIssue({ code: "custom", message: "Enter a valid 10-digit mobile number" }); return z.NEVER; }
  return n;
});

export const billOptionsInput = z
  .object({
    discountType: z.enum(["NONE", "PERCENT", "FLAT"]).optional(),
    discountValue: z.number().int().min(0).max(100_000_000).optional(),
    couponCode: text(24).optional(),
    tipPaise: paise.optional(),
    serviceChargeWaived: z.boolean().optional(),
    customerName: text(60).nullish().transform((v) => (v === undefined ? undefined : v || null)),
    customerPhone: optionalPhone,
  })
  .refine((v) => v.discountType !== "PERCENT" || (v.discountValue ?? 0) <= 10_000, { message: "A discount can't be more than 100%", path: ["discountValue"] });

export const paymentInput = z.object({
  mode: z.enum(["CASH", "UPI", "CARD"]),
  amountPaise: paise,
  reference: text(60).optional(),
  idempotencyKey: idem.optional(),
});

export const moveInput = z.object({ tableId: z.uuid() });
export const mergeInput = z.object({ intoSessionId: z.uuid() });
export const reasonInput = z.object({ reason: text(200).min(3, "Please give a short reason") });

export const couponInput = z
  .object({
    code: text(24).min(3).regex(/^[A-Za-z0-9_-]+$/, "Letters, numbers, - and _ only").transform((v) => v.toUpperCase()),
    type: z.enum(["PERCENT", "FLAT"]),
    value: z.number().int().min(1).max(10_000_000),
    minOrderPaise: paise.default(0),
    maxDiscountPaise: paise.nullish(),
    validUntil: z.iso.date().nullish(),
    usageLimit: z.number().int().min(1).max(1_000_000).nullish(),
    isActive: z.boolean().default(true),
  })
  .refine((v) => v.type !== "PERCENT" || v.value <= 10_000, { message: "A discount can't be more than 100%", path: ["value"] });
export type CouponInput = z.output<typeof couponInput>;

export const printerInput = z.object({
  name: text(40).min(1, "Give the printer a name"),
  kind: z.enum(["THERMAL_80", "THERMAL_58", "A4"]).default("THERMAL_80"),
  connection: z.enum(["AGENT", "BROWSER"]).default("AGENT"),
  purpose: z.enum(["BILL", "KITCHEN"]).default("BILL"),
  isDefault: z.boolean().default(false),
});
export type PrinterInput = z.output<typeof printerInput>;

export const agentAckInput = z.object({ ok: z.boolean(), error: text(300).optional() });

export const razorpayVerifyInput = z.object({
  razorpay_order_id: text(80).min(1),
  razorpay_payment_id: text(80).min(1),
  razorpay_signature: text(200).min(1),
});
