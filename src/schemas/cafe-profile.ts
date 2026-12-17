import { z } from "zod";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const day = z.object({ closed: z.boolean(), open: hhmm, close: hhmm });
const httpUrl = z.string().trim().max(200).refine((v) => v === "" || /^https?:\/\//i.test(v), "Must start with http:// or https://");

export const profilePatch = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  tagline: z.string().trim().max(120).nullable().optional(),
  cuisines: z.array(z.string().trim().min(1).max(30)).min(1).max(8).optional(),
  logoKey: z.string().regex(/^public\/[a-f0-9]{32}\.(png|jpg|webp)$/).optional(),
  coverKey: z.string().regex(/^public\/[a-f0-9]{32}\.(png|jpg|webp)$/).nullable().optional(),
  locality: z.string().trim().min(2).max(60).optional(),
  landmark: z.string().trim().max(80).nullable().optional(),
  addressLine: z.string().trim().min(3).max(160).optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  phones: z.array(z.string()).min(1).max(3).optional(),
  social: z.object({ instagram: z.string().trim().max(60).optional(), facebook: httpUrl.optional(), website: httpUrl.optional() }).optional(),
  openingHours: z.object({ mon: day, tue: day, wed: day, thu: day, fri: day, sat: day, sun: day }).optional(),
  gstInclusive: z.boolean().optional(),
  serviceChargePct: z.number().min(0).max(20).multipleOf(0.5).optional(),
  reservations: z.object({
    enabled: z.boolean(),
    autoConfirm: z.boolean(),
    durationMin: z.number().int().min(30).max(240),
    minLeadMin: z.number().int().min(0).max(1440),
    maxAdvanceDays: z.number().int().min(1).max(90),
    maxPerPhone: z.number().int().min(1).max(10),
  }).optional(),
  orderingEnabled: z.boolean().optional(),
  autoAcceptOrders: z.boolean().optional(),
});

export const photoInput = z.object({
  key: z.string().regex(/^public\/[a-f0-9]{32}\.(png|jpg|webp)$/),
  caption: z.string().trim().max(100).nullable().optional(),
});
