import type { StaffInput, StaffPatch } from "@/schemas/team";
import { logActivity, type Staff } from "@/server/activity";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { effectivePermissions, STAFF_PRESETS, type Permission } from "@/server/auth/permissions";
import { invalidatePrincipals } from "@/server/auth/principal";
import { db } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { generateTempPassword } from "@/server/platform/cafes";
import { assertWithinPlan } from "./plan";

export interface Manager extends Staff { permissions: ReadonlySet<Permission> }

const select = { id: true, name: true, email: true, phone: true, role: true, preset: true, permissions: true, isActive: true, lastLoginAt: true } as const;

export async function listStaff() {
  const rows = await db.user.findMany({ where: { deletedAt: null }, orderBy: [{ role: "asc" }, { createdAt: "asc" }], select });
  return rows.map((u) => ({ ...u, lastLoginAt: u.lastLoginAt?.toISOString() ?? null }));
}

/** Nobody can hand out more than they hold themselves. */
function resolvePermissions(by: Manager, role: "MANAGER" | "STAFF", preset: string, custom: Permission[]): Permission[] {
  if (role === "MANAGER") {
    if (by.role !== "OWNER") throw ApiError.forbidden("Only the owner can make someone a manager");
    return [];
  }
  const wanted = preset === "CUSTOM" ? custom : STAFF_PRESETS[preset as keyof typeof STAFF_PRESETS].permissions;
  const clean = [...new Set(wanted)].filter((p) => !p.startsWith("platform."));
  const extra = clean.filter((p) => !by.permissions.has(p));
  if (extra.length) throw ApiError.forbidden("You can't grant a permission you don't have");
  if (!clean.length) throw ApiError.badRequest("Choose at least one permission");
  return clean;
}

async function target(by: Manager, id: string) {
  const user = await db.user.findFirst({ where: { id, deletedAt: null }, select });
  if (!user) throw ApiError.notFound("Staff member not found");
  if (user.id === by.userId) throw ApiError.forbidden("You can't change your own access");
  if (user.role === "OWNER") throw ApiError.forbidden("The owner account can't be changed here");
  if (user.role === "MANAGER" && by.role !== "OWNER") throw ApiError.forbidden("Only the owner can change a manager");
  return user;
}

const taken = (e: unknown) => /Unique constraint|P2002|23505/.test(`${(e as Error).message} ${(e as { code?: string }).code}`);

/** Create a login. The temporary password is returned once for the owner to hand over. */
export async function createStaff(input: StaffInput, by: Manager) {
  await assertWithinPlan("staff");
  const permissions = resolvePermissions(by, input.role, input.preset, input.permissions);
  const password = generateTempPassword();
  try {
    const user = await db.user.create({
      data: {
        name: input.name, email: input.email, phone: input.phone ?? null, role: input.role,
        preset: input.role === "STAFF" ? input.preset : "CUSTOM", permissions, passwordHash: await hashPassword(password),
      },
      select,
    });
    await logActivity(by, "staff.create", "User", user.id, { name: user.name, role: user.role, preset: user.preset });
    return { id: user.id, email: user.email, tempPassword: password };
  } catch (e) {
    if (taken(e)) throw ApiError.conflict("That email or mobile number already has an account");
    throw e;
  }
}

export async function updateStaff(id: string, patch: StaffPatch, by: Manager) {
  const user = await target(by, id);
  const role = patch.role ?? (user.role as "MANAGER" | "STAFF");
  const changesAccess = patch.role !== undefined || patch.preset !== undefined || patch.permissions !== undefined;
  const preset = patch.preset ?? user.preset;
  const access = changesAccess
    ? { role, preset: role === "STAFF" ? preset : ("CUSTOM" as const), permissions: resolvePermissions(by, role, preset, patch.permissions ?? (user.permissions as Permission[])) }
    : {};
  await db.user.update({
    where: { id },
    data: {
      ...(patch.name ? { name: patch.name } : {}),
      ...access,
      // Turning someone off signs them out everywhere.
      ...(patch.isActive !== undefined ? { isActive: patch.isActive, tokenVersion: { increment: 1 } } : {}),
    },
  });
  invalidatePrincipals(id);
  await logActivity(by, "staff.update", "User", id, { name: user.name, changed: Object.keys(patch) });
}

export async function resetStaffPassword(id: string, by: Manager) {
  const user = await target(by, id);
  const password = generateTempPassword();
  await db.user.update({ where: { id }, data: { passwordHash: await hashPassword(password), tokenVersion: { increment: 1 } } });
  invalidatePrincipals(id);
  await logActivity(by, "staff.password_reset", "User", id, { name: user.name });
  return { tempPassword: password, email: user.email };
}

export async function removeStaff(id: string, by: Manager) {
  const user = await target(by, id);
  // Free the email/phone for reuse while keeping the row so history still shows who did what.
  await db.user.update({ where: { id }, data: { deletedAt: new Date(), isActive: false, email: `removed-${id}@removed.invalid`, phone: null, tokenVersion: { increment: 1 } } });
  invalidatePrincipals(id);
  await logActivity(by, "staff.remove", "User", id, { name: user.name, email: user.email });
}

export async function changeOwnPassword(userId: string, current: string, next: string) {
  const user = await db.user.findFirst({ where: { id: userId }, select: { passwordHash: true } });
  if (!user || !(await verifyPassword(user.passwordHash, current))) throw ApiError.badRequest("Your current password is not correct");
  await db.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(next), tokenVersion: { increment: 1 } } });
  invalidatePrincipals(userId);
}

export const grantable = (by: Manager) => [...effectivePermissions({ role: by.role, permissions: [...by.permissions] })];

// ── Shifts ──
async function cashCollected(userId: string, from: Date, to: Date) {
  const rows = await db.payment.findMany({ where: { status: "SUCCEEDED", createdAt: { gte: from, lte: to }, meta: { path: ["byUserId"], equals: userId } }, select: { mode: true, amountPaise: true } });
  const sum = (mode?: string) => rows.filter((r) => !mode || r.mode === mode).reduce((s, r) => s + r.amountPaise, 0);
  return { cashPaise: sum("CASH"), totalPaise: sum(), payments: rows.length };
}

export async function myShift(userId: string) {
  const open = await db.staffShift.findFirst({ where: { userId, endedAt: null } });
  if (!open) return null;
  return { id: open.id, startedAt: open.startedAt.toISOString(), openingCashPaise: open.openingCashPaise, ...(await cashCollected(userId, open.startedAt, new Date())) };
}

export async function startShift(userId: string, openingCashPaise: number) {
  if (await db.staffShift.findFirst({ where: { userId, endedAt: null }, select: { id: true } })) throw ApiError.conflict("Your shift is already running");
  await db.staffShift.create({ data: { userId, openingCashPaise } });
}

export async function endShift(userId: string, closingCashPaise?: number, note?: string) {
  const open = await db.staffShift.findFirst({ where: { userId, endedAt: null } });
  if (!open) throw ApiError.conflict("You haven't started a shift");
  await db.staffShift.update({ where: { id: open.id }, data: { endedAt: new Date(), closingCashPaise: closingCashPaise ?? null, note: note ?? null } });
}

export async function recentShifts() {
  const rows = await db.staffShift.findMany({ orderBy: { startedAt: "desc" }, take: 30, include: { user: { select: { name: true } } } });
  return Promise.all(rows.map(async (s) => {
    const money = await cashCollected(s.userId, s.startedAt, s.endedAt ?? new Date());
    const expected = s.openingCashPaise + money.cashPaise;
    return {
      id: s.id, name: s.user.name, startedAt: s.startedAt.toISOString(), endedAt: s.endedAt?.toISOString() ?? null,
      openingCashPaise: s.openingCashPaise, closingCashPaise: s.closingCashPaise, expectedCashPaise: expected, collectedPaise: money.totalPaise,
      differencePaise: s.closingCashPaise == null ? null : s.closingCashPaise - expected, note: s.note,
    };
  }));
}

export async function activityLog() {
  const rows = await db.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { id: true, action: true, meta: true, createdAt: true, actorRole: true, impersonatedBy: true } });
  return rows.map((r) => ({ id: r.id, action: r.action, meta: r.meta as Record<string, unknown>, at: r.createdAt.toISOString(), role: r.actorRole, impersonated: !!r.impersonatedBy }));
}
