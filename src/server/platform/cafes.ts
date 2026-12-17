import { randomBytes, randomInt } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { CafeStatus, Role } from "@/generated/prisma/enums";
import { adminDb } from "@/server/db/client";
import { hashPassword } from "@/server/auth/password";
import { invalidatePrincipals } from "@/server/auth/principal";
import { ApiError } from "@/server/http";
import { gridPositions } from "@/server/owner/tables";
import { notify } from "@/server/notify";
import { templates } from "@/server/notify/templates";
import { writeAudit } from "./audit";
import { canTransition, TRANSITIONS, type CafeAction } from "./transitions";

export interface Actor {
  userId: string;
  role: Role;
  ip?: string;
  userAgent?: string;
}

const appUrl = () => process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

/**
 * Move a cafe through the approval state machine.
 * The status flip is a conditional UPDATE (… WHERE status = from) so two admins clicking at once
 * can't both succeed, and the audit row commits atomically with the change.
 */
export async function transitionCafe(cafeId: string, action: CafeAction, actor: Actor, reason?: string) {
  const rule = TRANSITIONS[action];
  const cleanReason = reason?.trim();
  if (rule.needsReason && (!cleanReason || cleanReason.length < 5)) {
    throw ApiError.badRequest("Please give a reason (at least 5 characters) — it's shown to the café.");
  }

  const result = await adminDb.$transaction(async (tx) => {
    const cafe = await tx.cafe.findFirst({
      where: { id: cafeId, deletedAt: null },
      include: { users: { where: { role: "OWNER", deletedAt: null }, take: 1 } },
    });
    if (!cafe) throw ApiError.notFound("Café not found");
    if (!canTransition(action, cafe.status)) {
      throw ApiError.conflict(`A ${cafe.status.toLowerCase()} café can't be ${action}d.`);
    }

    const now = new Date();
    const flipped = await tx.cafe.updateMany({
      where: { id: cafeId, status: cafe.status },
      data: {
        status: rule.to,
        statusReason: rule.needsReason ? cleanReason : null,
        statusChangedAt: now,
        ...(action === "approve" ? { approvedAt: now } : {}),
        ...(action === "resubmit" ? { submittedAt: now } : {}),
      },
    });
    if (flipped.count !== 1) throw ApiError.conflict("This café was just updated by someone else. Refresh and try again.");

    if (action === "approve") {
      const has = await tx.subscription.count({ where: { cafeId } });
      if (!has) {
        const trial = await tx.plan.findUniqueOrThrow({ where: { code: "TRIAL" } });
        await tx.subscription.create({
          data: { cafeId, planId: trial.id, status: "TRIALING", expiresAt: new Date(now.getTime() + trial.trialDays * 86_400_000) },
        });
      }
      await createRequestedTables(tx, cafeId, cafe.settings);
    }
    if (action === "suspend") {
      // Revoke every session of the cafe's users immediately (JWTs carry a token version).
      await tx.user.updateMany({ where: { cafeId }, data: { tokenVersion: { increment: 1 } } });
    }

    await writeAudit(
      {
        action: `cafe.${action}`,
        actorId: actor.userId,
        actorRole: actor.role,
        cafeId,
        entity: "Cafe",
        entityId: cafeId,
        meta: { from: cafe.status, to: rule.to, ...(cleanReason ? { reason: cleanReason } : {}) },
        ip: actor.ip,
        userAgent: actor.userAgent,
      },
      tx,
    );
    return { cafe, owner: cafe.users[0] };
  });

  invalidatePrincipals();
  await notifyOwner(action, result.cafe.name, result.owner, cleanReason, cafeId);
  return { id: cafeId, status: rule.to };
}

/** The tables asked for at sign-up, ready with QR codes (never more than the plan allows). */
async function createRequestedTables(tx: Prisma.TransactionClient, cafeId: string, settings: Prisma.JsonValue) {
  const wanted = Number((settings as { requestedTables?: unknown } | null)?.requestedTables) || 0;
  if (wanted < 1 || (await tx.table.count({ where: { cafeId } })) > 0) return;
  const sub = await tx.subscription.findFirst({ where: { cafeId, status: { not: "CANCELLED" } }, orderBy: { createdAt: "desc" }, include: { plan: true } });
  const count = Math.min(100, wanted, sub?.plan.maxTables ?? wanted);
  await tx.table.createMany({
    data: gridPositions(count).map((position, i) => ({ cafeId, number: i + 1, token: randomBytes(16).toString("base64url"), ...position })),
  });
}

async function notifyOwner(
  action: CafeAction,
  cafe: string,
  owner: { id: string; name: string; email: string; phone: string | null } | undefined,
  reason: string | undefined,
  cafeId: string,
) {
  if (!owner) return;
  const base = { owner: owner.name, cafe };
  const msg =
    action === "approve" ? templates["cafe.approved"]({ ...base, loginUrl: `${appUrl()}/login` })
    : action === "reject" ? templates["cafe.rejected"]({ ...base, reason: reason!, fixUrl: `${appUrl()}/login` })
    : action === "suspend" ? templates["cafe.suspended"]({ ...base, reason: reason! })
    : action === "reactivate" ? templates["cafe.reactivated"]({ ...base, loginUrl: `${appUrl()}/login` })
    : templates["cafe.resubmitted"](base);
  const template = `cafe.${action === "resubmit" ? "resubmitted" : action === "approve" ? "approved" : action === "reject" ? "rejected" : action === "suspend" ? "suspended" : "reactivated"}`;

  await notify({ channel: "EMAIL", template, to: owner.email, ...msg, cafeId, userId: owner.id });
  if (owner.phone) {
    await notify({ channel: "SMS", template, to: owner.phone, body: msg.body, cafeId, userId: owner.id });
    // WhatsApp is provider-agnostic: enable by registering a provider for the channel.
  }
}

/** Apply the same action to many cafes. Failures are reported per cafe instead of aborting the batch. */
export async function bulkTransition(ids: string[], action: Exclude<CafeAction, "resubmit">, actor: Actor, reason?: string) {
  const unique = [...new Set(ids)].slice(0, 100);
  const done: string[] = [];
  const failed: Array<{ id: string; error: string }> = [];
  for (const id of unique) {
    try {
      await transitionCafe(id, action, actor, reason);
      done.push(id);
    } catch (e) {
      failed.push({ id, error: e instanceof ApiError ? e.message : "Unexpected error" });
    }
  }
  return { done, failed };
}

/** Generate a one-time password: 12 chars, no look-alike characters, always has a letter and a digit. */
export function generateTempPassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ";
  const digits = "23456789";
  const all = letters + digits;
  const chars = [letters[randomInt(letters.length)], digits[randomInt(digits.length)]];
  while (chars.length < 12) chars.push(all[randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

/** Reset the owner's password and sign out all their sessions. Returns the temp password ONCE. */
export async function resetOwnerPassword(cafeId: string, actor: Actor) {
  const owner = await adminDb.user.findFirst({ where: { cafeId, role: "OWNER", deletedAt: null } });
  if (!owner) throw ApiError.notFound("This café has no owner account");
  const temp = generateTempPassword();
  await adminDb.$transaction(async (tx) => {
    await tx.user.update({ where: { id: owner.id }, data: { passwordHash: await hashPassword(temp), tokenVersion: { increment: 1 } } });
    await writeAudit(
      { action: "user.password_reset", actorId: actor.userId, actorRole: actor.role, cafeId, entity: "User", entityId: owner.id, ip: actor.ip, userAgent: actor.userAgent },
      tx,
    );
  });
  invalidatePrincipals(owner.id);
  const msg = templates["user.password_reset"]({ owner: owner.name });
  await notify({ channel: "EMAIL", template: "user.password_reset", to: owner.email, ...msg, cafeId, userId: owner.id });
  return { tempPassword: temp, ownerEmail: owner.email };
}

// ── Queries ─────────────────────────────────────────────────────────────────

export const SORTABLE = ["name", "city", "status", "createdAt", "submittedAt"] as const;
export type SortKey = (typeof SORTABLE)[number];

export interface CafeQuery {
  q?: string;
  status?: CafeStatus;
  city?: string;
  plan?: string;
  sort?: SortKey;
  dir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}

export async function listCafes(query: CafeQuery) {
  const pageSize = Math.min(Math.max(query.pageSize ?? 15, 5), 100);
  const sort: SortKey = SORTABLE.includes(query.sort as SortKey) ? (query.sort as SortKey) : "createdAt";
  const dir = query.dir === "asc" ? "asc" : "desc";
  const q = query.q?.trim();

  const where: Prisma.CafeWhereInput = {
    deletedAt: null,
    ...(query.status ? { status: query.status } : {}),
    ...(query.city ? { city: query.city } : {}),
    ...(query.plan ? { subscriptions: { some: { plan: { code: query.plan }, status: { in: ["TRIALING", "ACTIVE", "GRACE"] } } } } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { slug: { contains: q, mode: "insensitive" } },
            { locality: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            { users: { some: { OR: [{ name: { contains: q, mode: "insensitive" } }, { phone: { contains: q.replace(/\s/g, "") } }] } } },
          ],
        }
      : {}),
  };

  const total = await adminDb.cafe.count({ where });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(query.page ?? 1, 1), pages);

  const rows = await adminDb.cafe.findMany({
    where,
    orderBy: [{ [sort]: dir }, { id: "asc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: {
      id: true, slug: true, name: true, city: true, locality: true, status: true, createdAt: true, submittedAt: true, logoUrl: true,
      users: { where: { role: "OWNER" }, take: 1, select: { name: true, phone: true } },
      subscriptions: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, plan: { select: { code: true, name: true } } } },
    },
  });
  return { rows, total, page, pages, pageSize, sort, dir };
}

export async function cafeFacets() {
  const [cities, plans] = await Promise.all([
    adminDb.cafe.findMany({ where: { deletedAt: null }, distinct: ["city"], select: { city: true }, orderBy: { city: "asc" } }),
    adminDb.plan.findMany({ where: { isActive: true }, select: { code: true, name: true }, orderBy: { sortOrder: "asc" } }),
  ]);
  return { cities: cities.map((c) => c.city), plans };
}

export async function getCafeDetail(id: string) {
  const cafe = await adminDb.cafe.findFirst({
    where: { id, deletedAt: null },
    include: {
      users: { where: { deletedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, email: true, phone: true, role: true, preset: true, isActive: true, lastLoginAt: true, phoneVerifiedAt: true } },
      documents: { orderBy: { createdAt: "asc" } },
      subscriptions: { orderBy: { createdAt: "desc" }, take: 3, include: { plan: true } },
      _count: { select: { tables: true, items: true, orders: true } },
    },
  });
  if (!cafe) return null;
  const [audit, notifications] = await Promise.all([
    adminDb.auditLog.findMany({ where: { cafeId: id }, orderBy: { createdAt: "desc" }, take: 25, include: { actor: { select: { name: true, role: true } } } }),
    adminDb.notification.findMany({ where: { cafeId: id }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, channel: true, template: true, recipient: true, status: true, createdAt: true } }),
  ]);
  // Other cafés sharing a legal id or phone number: a classic sign of a duplicate / fraudulent signup.
  const ids = [cafe.fssai && { fssai: cafe.fssai }, cafe.gstin && { gstin: cafe.gstin }, cafe.pan && { pan: cafe.pan }, cafe.phones.length && { phones: { hasSome: cafe.phones } }].filter(Boolean) as object[];
  const others = ids.length
    ? await adminDb.cafe.findMany({ where: { id: { not: id }, deletedAt: null, OR: ids }, select: { id: true, name: true, fssai: true, gstin: true, pan: true, phones: true } })
    : [];
  const duplicates = others.flatMap((o) => [
    cafe.fssai && o.fssai === cafe.fssai ? { id: o.id, name: o.name, field: "FSSAI" as const } : null,
    cafe.gstin && o.gstin === cafe.gstin ? { id: o.id, name: o.name, field: "GSTIN" as const } : null,
    cafe.pan && o.pan === cafe.pan ? { id: o.id, name: o.name, field: "PAN" as const } : null,
    o.phones.some((p) => cafe.phones.includes(p)) ? { id: o.id, name: o.name, field: "phone" as const } : null,
  ]).filter((d): d is NonNullable<typeof d> => d !== null);
  return { cafe, audit, notifications, duplicates };
}

export async function platformStats() {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const eightWeeksAgo = new Date(Date.now() - 56 * 86_400_000);
  const [byStatus, activeSubs, revenue, ordersToday, recent, pending] = await Promise.all([
    adminDb.cafe.groupBy({ by: ["status"], where: { deletedAt: null }, _count: { _all: true } }),
    adminDb.subscription.count({ where: { status: { in: ["TRIALING", "ACTIVE", "GRACE"] } } }),
    adminDb.invoice.aggregate({ where: { status: "PAID" }, _sum: { amountPaise: true } }),
    adminDb.order.count({ where: { createdAt: { gte: startOfDay } } }),
    adminDb.cafe.findMany({ where: { deletedAt: null, createdAt: { gte: eightWeeksAgo } }, select: { createdAt: true } }),
    adminDb.cafe.findMany({
      where: { deletedAt: null, status: "PENDING" },
      orderBy: { submittedAt: "asc" },
      take: 6,
      select: { id: true, name: true, locality: true, submittedAt: true, users: { where: { role: "OWNER" }, take: 1, select: { name: true } } },
    }),
  ]);

  const counts: Record<CafeStatus, number> = { DRAFT: 0, PENDING: 0, APPROVED: 0, REJECTED: 0, SUSPENDED: 0 };
  for (const g of byStatus) counts[g.status] = g._count._all;

  // Registrations per week for the last 8 weeks (oldest → newest).
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const start = new Date(Date.now() - (7 - i) * 7 * 86_400_000);
    return { start, label: start.toLocaleDateString("en-IN", { day: "numeric", month: "short" }), cafes: 0 };
  });
  for (const c of recent) {
    const idx = weeks.findLastIndex((w) => c.createdAt >= w.start);
    if (idx >= 0) weeks[idx].cafes++;
  }

  return {
    counts,
    total: Object.values(counts).reduce((a, b) => a + b, 0),
    activeSubs,
    revenuePaise: revenue._sum.amountPaise ?? 0,
    ordersToday,
    pending,
    growth: weeks.map(({ label, cafes }) => ({ label, cafes })),
  };
}

export async function listAudit(opts: { page?: number; action?: string; cafeId?: string }) {
  const pageSize = 30;
  const where: Prisma.AuditLogWhereInput = {
    ...(opts.action ? { action: { startsWith: opts.action } } : {}),
    ...(opts.cafeId ? { cafeId: opts.cafeId } : {}),
  };
  const total = await adminDb.auditLog.count({ where });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(opts.page ?? 1, 1), pages);
  const rows = await adminDb.auditLog.findMany({
    where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize,
    include: { actor: { select: { name: true, role: true } }, cafe: { select: { name: true, id: true } } },
  });
  return { rows, total, page, pages };
}
