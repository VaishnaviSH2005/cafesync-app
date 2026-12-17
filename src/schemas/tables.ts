import { z } from "zod";

export const SHAPES = ["ROUND", "SQUARE", "RECT"] as const;
const label = z.string().trim().max(30).optional().nullable().transform((v) => (v === undefined ? undefined : v ? v : null));

export const tableInput = z.object({
  number: z.number().int().min(1).max(999),
  label,
  capacity: z.number().int().min(1).max(30).default(4),
  zoneId: z.uuid().nullable().optional(),
  shape: z.enum(SHAPES).default("SQUARE"),
  posX: z.number().min(0).max(100).nullable().optional(),
  posY: z.number().min(0).max(100).nullable().optional(),
  rotation: z.number().int().min(0).max(359).default(0),
  isActive: z.boolean().default(true),
});
export const tablePatch = tableInput.partial();

/** Create many numbered tables in one go ("I have 12 tables"). */
export const bulkTables = z.object({
  count: z.number().int().min(1).max(60),
  capacity: z.number().int().min(1).max(30).default(4),
  zoneId: z.uuid().nullable().optional(),
  shape: z.enum(SHAPES).default("SQUARE"),
});

export const layoutInput = z.object({
  tables: z.array(z.object({
    id: z.uuid(),
    posX: z.number().min(0).max(100).nullable(),
    posY: z.number().min(0).max(100).nullable(),
    shape: z.enum(SHAPES).optional(),
    rotation: z.number().int().min(0).max(359).optional(),
  })).min(1).max(200),
});

export const zoneInput = z.object({ name: z.string().trim().min(1).max(40) });
