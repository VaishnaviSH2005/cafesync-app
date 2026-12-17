import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import type { z } from "zod";
import { db, tenantTx } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { assertWithinPlan } from "./plan";
import type { bulkTables, layoutInput, tableInput, tablePatch } from "@/schemas/tables";

const live = { deletedAt: null } as const;
const newToken = () => randomBytes(16).toString("base64url");

const errText = (e: unknown) => `${(e as Error)?.message ?? ""} ${JSON.stringify((e as { cause?: unknown })?.cause ?? {})}`;
const isDup = (e: unknown, what: string) => errText(e).includes(what) || errText(e).includes("23505");

/** The URL a table's QR code points at. */
export const tableUrl = (token: string, origin?: string) => `${(process.env.NEXT_PUBLIC_APP_URL || origin || "http://localhost:3000").replace(/\/$/, "")}/t/${token}`;

export async function listTables() {
  const [zones, tables, busy] = await Promise.all([
    db.zone.findMany({ where: live, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.table.findMany({ where: live, orderBy: { number: "asc" } }),
    db.tableSession.findMany({ where: { status: { not: "CLOSED" } }, select: { tableId: true } }),
  ]);
  const occupied = new Set(busy.map((b) => b.tableId));
  return { zones, tables: tables.map((t) => ({ ...t, hasOpenSession: occupied.has(t.id) })) };
}

async function assertZone(zoneId?: string | null) {
  if (zoneId && !(await db.zone.findFirst({ where: { id: zoneId, ...live }, select: { id: true } }))) throw ApiError.badRequest("Unknown zone");
}

export async function createTable(input: z.output<typeof tableInput>) {
  await assertZone(input.zoneId);
  await assertWithinPlan("tables");
  try {
    return await db.table.create({ data: { ...input, token: newToken() } });
  } catch (e) {
    if (isDup(e, "Table_cafeId_number_live_key")) throw ApiError.conflict(`Table ${input.number} already exists`);
    throw e;
  }
}

/** Evenly lay N new tables out on the floor so a brand-new café sees something sensible immediately. */
export function gridPositions(count: number, startIndex = 0, perRow = 5): { posX: number; posY: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const n = startIndex + i;
    return { posX: Math.min(95, 14 + (n % perRow) * 18), posY: Math.min(90, 18 + Math.floor(n / perRow) * 22) };
  });
}

export async function bulkCreateTables(input: z.output<typeof bulkTables>) {
  await assertZone(input.zoneId);
  await assertWithinPlan("tables", input.count);
  const max = await db.table.aggregate({ where: live, _max: { number: true } });
  const placed = await db.table.count({ where: { ...live, posX: { not: null } } });
  const start = (max._max.number ?? 0) + 1;
  const pos = gridPositions(input.count, placed);
  try {
    await tenantTx((tx) =>
      tx.table.createMany({
        data: Array.from({ length: input.count }, (_, i) => ({ number: start + i, capacity: input.capacity, zoneId: input.zoneId ?? null, shape: input.shape, token: newToken(), ...pos[i] })),
      }),
    );
  } catch (e) {
    if (isDup(e, "Table_cafeId_number_live_key")) throw ApiError.conflict("Table numbers clashed — please try again");
    throw e;
  }
  return { created: input.count, from: start, to: start + input.count - 1 };
}

export async function updateTable(id: string, patch: z.output<typeof tablePatch>) {
  await assertZone(patch.zoneId);
  try {
    const res = await db.table.updateMany({ where: { id, ...live }, data: patch });
    if (res.count === 0) throw ApiError.notFound("Table not found");
  } catch (e) {
    if (isDup(e, "Table_cafeId_number_live_key")) throw ApiError.conflict(`Table ${patch.number} already exists`);
    throw e;
  }
  return db.table.findFirstOrThrow({ where: { id } });
}

export async function deleteTable(id: string) {
  const t = await db.table.findFirst({ where: { id, ...live } });
  if (!t) throw ApiError.notFound("Table not found");
  if (await db.tableSession.count({ where: { tableId: id, status: { not: "CLOSED" } } })) throw ApiError.conflict(`Table ${t.number} has guests right now`);
  const upcoming = await db.reservation.count({ where: { tableId: id, status: { in: ["PENDING", "CONFIRMED", "SEATED"] }, endsAt: { gt: new Date() } } });
  if (upcoming) throw ApiError.conflict(`Table ${t.number} has ${upcoming} upcoming reservation${upcoming === 1 ? "" : "s"}. Cancel or move them first.`);
  // Soft delete and free the number + invalidate the QR code.
  await db.table.updateMany({ where: { id }, data: { deletedAt: new Date(), isActive: false, token: newToken() } });
}

export async function saveLayout(input: z.output<typeof layoutInput>) {
  await tenantTx(async (tx) => {
    for (const t of input.tables) {
      const { id, ...data } = t;
      await tx.table.updateMany({ where: { id, ...live }, data });
    }
  });
  return { saved: input.tables.length };
}

/** Print a new QR (old printed codes stop working). */
export async function regenerateToken(id: string) {
  const res = await db.table.updateMany({ where: { id, ...live }, data: { token: newToken() } });
  if (res.count === 0) throw ApiError.notFound("Table not found");
  return db.table.findFirstOrThrow({ where: { id }, select: { id: true, number: true, token: true } });
}

export async function qrFor(id: string, format: "svg" | "png", origin?: string) {
  const t = await db.table.findFirst({ where: { id, ...live }, select: { token: true, number: true } });
  if (!t) throw ApiError.notFound("Table not found");
  const url = tableUrl(t.token, origin);
  const opts = { errorCorrectionLevel: "M", margin: 2, color: { dark: "#3f0a14", light: "#ffffff" } } as const;
  return format === "svg"
    ? { body: await QRCode.toString(url, { ...opts, type: "svg" }), type: "image/svg+xml", number: t.number }
    : { body: await QRCode.toBuffer(url, { ...opts, width: 768 }), type: "image/png", number: t.number };
}

// ── Zones ──
export async function createZone(name: string) {
  const last = await db.zone.aggregate({ where: live, _max: { sortOrder: true } });
  try {
    return await db.zone.create({ data: { name, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
  } catch (e) {
    if (isDup(e, "Zone_cafeId_name_live_key")) throw ApiError.conflict(`A zone called “${name}” already exists`);
    throw e;
  }
}
export async function renameZone(id: string, name: string) {
  try {
    const res = await db.zone.updateMany({ where: { id, ...live }, data: { name } });
    if (res.count === 0) throw ApiError.notFound("Zone not found");
  } catch (e) {
    if (isDup(e, "Zone_cafeId_name_live_key")) throw ApiError.conflict(`A zone called “${name}” already exists`);
    throw e;
  }
  return db.zone.findFirstOrThrow({ where: { id } });
}
export async function deleteZone(id: string) {
  const res = await db.zone.updateMany({ where: { id, ...live }, data: { deletedAt: new Date() } });
  if (res.count === 0) throw ApiError.notFound("Zone not found");
  await db.table.updateMany({ where: { zoneId: id }, data: { zoneId: null } });
}
