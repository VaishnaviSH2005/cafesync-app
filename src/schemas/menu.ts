import { z } from "zod";

const storageKey = z.string().regex(/^public\/[a-f0-9]{32}\.(png|jpg|webp)$/, "Invalid image");
const text = (max: number) => z.string().trim().max(max);
/** Optional text: omitted stays omitted (so PATCH never wipes it); "" or null clears it. */
const optText = (max: number) => text(max).optional().nullable().transform((v) => (v === undefined ? undefined : v ? v : null));

export const TAGS = ["bestseller", "spicy", "new", "chef_special", "jain", "healthy"] as const;
export const DIETS = ["VEG", "NON_VEG", "EGG"] as const;
export const GST_SLABS_BPS = [0, 500, 1200, 1800, 2800] as const;

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
/** When a category is on sale, e.g. breakfast 07:00–11:30. null = all day. */
export const scheduleInput = z.object({ from: clock, to: clock, days: z.array(z.number().int().min(0).max(6)).min(1, "Pick at least one day").max(7) });

export const categoryInput = z.object({
  name: text(60).min(1, "Give the category a name"),
  nameKn: optText(60),
  isActive: z.boolean().default(true),
  schedule: scheduleInput.nullable().optional(),
});
export const categoryPatch = categoryInput.partial();

export const variantInput = z.object({
  id: z.uuid().optional(),
  name: text(40).min(1),
  nameKn: optText(40),
  pricePaise: z.number().int().min(0).max(1_000_000),
  isDefault: z.boolean().default(false),
});

export const itemInput = z
  .object({
    categoryId: z.uuid(),
    name: text(80).min(1, "Give the item a name"),
    nameKn: optText(80),
    description: optText(300),
    descriptionKn: optText(300),
    imageKey: storageKey.nullable().optional(),
    diet: z.enum(DIETS).default("VEG"),
    pricePaise: z.number().int().min(0).max(1_000_000), // ₹10,000
    taxBps: z.number().int().refine((v) => (GST_SLABS_BPS as readonly number[]).includes(v), "Use a GST slab: 0, 5, 12, 18 or 28%").default(500),
    prepMinutes: z.number().int().min(1).max(180).default(10),
    tags: z.array(z.enum(TAGS)).max(6).default([]),
    station: optText(30),
    isAvailable: z.boolean().default(true),
    stockCount: z.number().int().min(0).max(100_000).nullable().optional(),
    lowStockAt: z.number().int().min(0).max(100_000).nullable().optional(),
    variants: z.array(variantInput).max(8).default([]),
    modifierGroupIds: z.array(z.uuid()).max(10).default([]),
  })
  .refine((v) => v.variants.length === 0 || v.variants.filter((x) => x.isDefault).length === 1, {
    message: "Mark exactly one size as the default",
    path: ["variants"],
  });

/** Partial update. Variants/modifiers are replaced wholesale only when supplied. */
export const itemPatch = z.object({
  categoryId: z.uuid().optional(),
  name: text(80).min(1).optional(),
  nameKn: optText(80),
  description: optText(300),
  descriptionKn: optText(300),
  imageKey: storageKey.nullable().optional(),
  diet: z.enum(DIETS).optional(),
  pricePaise: z.number().int().min(0).max(1_000_000).optional(),
  taxBps: z.number().int().refine((v) => (GST_SLABS_BPS as readonly number[]).includes(v)).optional(),
  prepMinutes: z.number().int().min(1).max(180).optional(),
  tags: z.array(z.enum(TAGS)).max(6).optional(),
  station: optText(30),
  isAvailable: z.boolean().optional(),
  stockCount: z.number().int().min(0).max(100_000).nullable().optional(),
  lowStockAt: z.number().int().min(0).max(100_000).nullable().optional(),
  variants: z.array(variantInput).max(8).optional(),
  modifierGroupIds: z.array(z.uuid()).max(10).optional(),
}).refine((v) => !v.variants || v.variants.length === 0 || v.variants.filter((x) => x.isDefault).length === 1, { message: "Mark exactly one size as the default", path: ["variants"] });

/** Keys a user with only `menu.availability` (waiter, kitchen) may change. */
export const AVAILABILITY_KEYS = ["isAvailable", "stockCount", "lowStockAt"] as const;

export const modifierGroupInput = z
  .object({
    name: text(50).min(1),
    nameKn: optText(50),
    minSelect: z.number().int().min(0).max(10).default(0),
    maxSelect: z.number().int().min(1).max(10).default(1),
    modifiers: z.array(z.object({
      name: text(50).min(1), nameKn: optText(50), pricePaise: z.number().int().min(0).max(100_000).default(0), isAvailable: z.boolean().default(true),
    })).min(1, "Add at least one option").max(30),
  })
  .refine((v) => v.maxSelect >= v.minSelect, { message: "Max must be at least the minimum", path: ["maxSelect"] });

export const reorderInput = z.object({ type: z.enum(["category", "item"]), ids: z.array(z.uuid()).min(1).max(500) });

export const importInput = z.object({ csv: z.string().min(1).max(500_000), apply: z.boolean().default(false) });
export const priceChangeInput = z.object({
  categoryIds: z.array(z.uuid()).max(100).default([]),
  type: z.enum(["PERCENT", "FLAT"]),
  /** Percent, or rupees. Negative lowers prices. */
  value: z.number().min(-90).max(500),
  roundTo: z.union([z.literal(1), z.literal(100), z.literal(500), z.literal(1000)]).default(100),
  apply: z.boolean().default(false),
});
