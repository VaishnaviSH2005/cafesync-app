import { z } from "zod";
import { UPI_ID_RE } from "@/lib/upi";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

export const settingsPatch = z.object({
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #9B1B30").optional(),
  gstInclusive: z.boolean().optional(),
  serviceChargePct: z.number().min(0).max(30).optional(),
  requirePhone: z.boolean().optional(),
  hoursOnly: z.boolean().optional(),
  minOrderPaise: z.number().int().min(0).max(1_000_000).optional(),
  geofence: z.object({ enabled: z.boolean(), radiusM: z.number().int().min(50).max(5000) }).optional(),
  billing: z
    .object({
      upiId: z.string().trim().max(80).refine((v) => v === "" || UPI_ID_RE.test(v), "A UPI ID looks like name@bank"),
      /** Storage key of the uploaded payment scanner picture; empty removes it. */
      upiQrKey: z.string().regex(/^$|^public\/[a-f0-9]{32}\.(png|jpg|webp)$/, "Upload the picture again"),
      footerNote: z.string().trim().max(160),
      autoPrintBill: z.boolean(),
      autoPrintKot: z.boolean(),
      pointsPer100: z.number().int().min(0).max(100),
    })
    .partial()
    .optional(),
  happyHour: z
    .object({
      enabled: z.boolean(),
      days: z.array(z.number().int().min(0).max(6)).max(7),
      from: time,
      to: time,
      percentOff: z.number().int().min(0).max(90),
      categoryIds: z.array(z.uuid()).max(50),
    })
    .optional(),
  /** Secrets are write-only: send a value to replace it, omit to keep it, `null` to disconnect. */
  razorpay: z
    .object({
      keyId: z.string().trim().regex(/^rzp_(test|live)_[A-Za-z0-9]+$/, "Key ids start with rzp_test_ or rzp_live_"),
      keySecret: z.string().trim().min(8).max(100).optional(),
      webhookSecret: z.string().trim().min(6).max(100).optional(),
    })
    .nullable()
    .optional(),
});
export type SettingsPatch = z.output<typeof settingsPatch>;
