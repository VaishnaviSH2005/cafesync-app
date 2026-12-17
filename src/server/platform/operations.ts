import type { z } from "zod";
import { hasUpiAddon, UPI_ADDON } from "@/lib/addons";
import { moduleStates } from "@/lib/modules";
import { invalidatePrincipals } from "@/server/auth/principal";
import { percentOf } from "@/lib/money";
import { planState } from "@/lib/plan-rules";
import { istDayRange } from "@/lib/reservation-rules";
import type { announcementInput, flagsInput, planInput, PlatformSettings, subscriptionInput } from "@/schemas/team";
import { adminDb } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { writeAudit } from "./audit";
import type { Actor } from "./cafes";

/** The Super Admin's running of the platform: plans, our invoices, announcements, support, settings. */

const audit = (actor: Actor, action: string, entity: string, entityId: string, cafeId: string | null, meta: Record<string, unknown> = {}, tx?: Parameters<typeof writeAudit>[1]) =>
  writeAudit({ action, entity, entityId, cafeId, meta, actorId: actor.userId, actorRole: actor.role, ip: actor.ip, userAgent: actor.userAgent }, tx);

// ── Platform settings ──
export const DEFAULT_PLATFORM: PlatformSettings = { name: "CafeOS", supportEmail: "", supportPhone: "", gstin: "", invoiceTaxBps: 1800 };

export async function platformSettings(): Promise<PlatformSettings> {
  const row = await adminDb.platformSetting.findUnique({ where: { key: "platform" } });
  return { ...DEFAULT_PLATFORM, ...((row?.value ?? {}) as Partial<PlatformSettings>) };
}

export async function savePlatformSettings(value: PlatformSettings, actor: Actor) {
  await adminDb.platformSetting.upsert({ where: { key: "platform" }, create: { key: "platform", value }, update: { value } });
  await audit(actor, "platform.settings", "PlatformSetting", "platform", null);
  return value;
}

// ── Plans ──
export async function listPlans() {
  const plans = await adminDb.plan.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { _count: { select: { subscriptions: { where: { status: { not: "CANCELLED" } } } } } } });
  return plans.map((p) => ({
    id: p.id, code: p.code, name: p.name, pricePaise: p.pricePaise, intervalDays: p.intervalDays, trialDays: p.trialDays, maxTables: p.maxTables,
    maxStaff: p.maxStaff, maxMenuItems: p.maxMenuItems, isActive: p.isActive, sortOrder: p.sortOrder, subscribers: p._count.subscriptions,
  }));
}

export async function savePlan(input: z.output<typeof planInput>, actor: Actor, id?: string) {
  const clash = await adminDb.plan.findFirst({ where: { code: input.code, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
  if (clash) throw ApiError.conflict(`A plan with code ${input.code} already exists`);
  if (id) {
    const current = await adminDb.plan.findUnique({ where: { id } });
    if (!current) throw ApiError.notFound("Plan not found");
    if (current.code === "TRIAL" && (input.code !== "TRIAL" || !input.isActive)) throw ApiError.conflict("The trial plan is assigned on approval and must stay active");
  }
  const plan = id ? await adminDb.plan.update({ where: { id }, data: input }) : await adminDb.plan.create({ data: input });
  await audit(actor, id ? "plan.update" : "plan.create", "Plan", plan.id, null, { code: plan.code });
  return plan;
}

// ── Subscriptions and our invoices ──
async function invoiceNumber(tx: Pick<typeof adminDb, "$queryRaw">) {
  const rows = await tx.$queryRaw<{ n: number }[]>`
    INSERT INTO "PlatformSetting" ("key", "value", "updatedAt") VALUES ('invoiceSeq', '1'::jsonb, now())
    ON CONFLICT ("key") DO UPDATE SET "value" = to_jsonb(("PlatformSetting"."value")::text::int + 1), "updatedAt" = now()
    RETURNING ("value")::text::int AS n`;
  return `INV-${new Date().getFullYear()}-${String(rows[0].n).padStart(5, "0")}`;
}

/** Put a café on a plan for `days`, replacing whatever it had. */
export async function assignPlan(cafeId: string, input: z.output<typeof subscriptionInput>, actor: Actor) {
  const [cafe, plan, settings] = await Promise.all([
    adminDb.cafe.findFirst({ where: { id: cafeId, deletedAt: null }, select: { id: true } }),
    adminDb.plan.findUnique({ where: { id: input.planId } }),
    platformSettings(),
  ]);
  if (!cafe) throw ApiError.notFound("Café not found");
  if (!plan || !plan.isActive) throw ApiError.badRequest("Choose an active plan");

  return adminDb.$transaction(async (tx) => {
    await tx.subscription.updateMany({ where: { cafeId, status: { not: "CANCELLED" } }, data: { status: "CANCELLED", cancelledAt: new Date() } });
    const sub = await tx.subscription.create({
      data: { cafeId, planId: plan.id, status: plan.code === "TRIAL" ? "TRIALING" : "ACTIVE", graceDays: input.graceDays, expiresAt: new Date(Date.now() + input.days * 86_400_000) },
    });
    let invoice: string | null = null;
    if (input.invoice && plan.pricePaise > 0) {
      // Charge for as many billing periods as the new term covers.
      const amount = Math.round((plan.pricePaise * input.days) / plan.intervalDays);
      invoice = await invoiceNumber(tx);
      await tx.invoice.create({
        data: { cafeId, subscriptionId: sub.id, number: invoice, amountPaise: amount, taxPaise: percentOf(amount, settings.invoiceTaxBps), dueAt: new Date(Date.now() + 7 * 86_400_000), meta: { plan: plan.name, days: input.days } },
      });
    }
    await audit(actor, "subscription.assign", "Subscription", sub.id, cafeId, { plan: plan.code, days: input.days, invoice }, tx);
    return { id: sub.id, invoice };
  });
}

export async function listInvoices() {
  const rows = await adminDb.invoice.findMany({ orderBy: { issuedAt: "desc" }, take: 200, include: { cafe: { select: { id: true, name: true } } } });
  const totals = await adminDb.invoice.groupBy({ by: ["status"], _sum: { amountPaise: true, taxPaise: true } });
  const of = (s: string) => { const t = totals.find((x) => x.status === s); return (t?._sum.amountPaise ?? 0) + (t?._sum.taxPaise ?? 0); };
  return {
    paidPaise: of("PAID"), duePaise: of("DUE"),
    invoices: rows.map((i) => ({ id: i.id, number: i.number, cafe: i.cafe, amountPaise: i.amountPaise, taxPaise: i.taxPaise, status: i.status, issuedAt: i.issuedAt.toISOString(), paidAt: i.paidAt?.toISOString() ?? null })),
  };
}

export async function updateInvoice(id: string, action: "paid" | "void", actor: Actor) {
  const r = await adminDb.invoice.updateMany({ where: { id, status: "DUE" }, data: action === "paid" ? { status: "PAID", paidAt: new Date() } : { status: "VOID" } });
  if (!r.count) throw ApiError.conflict("Only an unpaid invoice can be changed");
  const inv = await adminDb.invoice.findUniqueOrThrow({ where: { id } });
  await audit(actor, `invoice.${action}`, "Invoice", id, inv.cafeId, { number: inv.number });
}

export async function cafeSubscription(cafeId: string) {
  const [cafe, sub, plans] = await Promise.all([
    adminDb.cafe.findFirst({ where: { id: cafeId }, select: { featureFlags: true } }),
    adminDb.subscription.findFirst({ where: { cafeId, status: { not: "CANCELLED" } }, orderBy: { createdAt: "desc" }, include: { plan: true } }),
    adminDb.plan.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, intervalDays: true } }),
  ]);
  return {
    current: sub ? { plan: sub.plan.name, planId: sub.planId, expiresAt: sub.expiresAt.toISOString(), ...planState(sub) } : null,
    plans,
    flags: moduleStates(cafe?.featureFlags),
  };
}

export async function setFlags(cafeId: string, input: z.output<typeof flagsInput>, actor: Actor) {
  const { invoice: raiseInvoice, ...flags } = input;
  const cafe = await adminDb.cafe.findFirst({ where: { id: cafeId, deletedAt: null }, select: { featureFlags: true } });
  if (!cafe) throw ApiError.notFound("Café not found");
  const next = { ...((cafe.featureFlags ?? {}) as object), ...flags };
  const newlyOn = flags.upiPayments === true && !hasUpiAddon(cafe.featureFlags);
  const settings = newlyOn && raiseInvoice ? await platformSettings() : null;

  const invoice = await adminDb.$transaction(async (tx) => {
    await tx.cafe.update({ where: { id: cafeId }, data: { featureFlags: next } });
    if (!settings) return null;
    // The add-on is billed like a plan: one period up front, GST on top, due in a week.
    const number = await invoiceNumber(tx);
    await tx.invoice.create({
      data: { cafeId, number, amountPaise: UPI_ADDON.pricePaise, taxPaise: percentOf(UPI_ADDON.pricePaise, settings.invoiceTaxBps), dueAt: new Date(Date.now() + 7 * 86_400_000), meta: { addon: UPI_ADDON.name, days: UPI_ADDON.intervalDays } },
    });
    return number;
  });
  invalidatePrincipals(); // people already signed in feel the change at once
  await audit(actor, "cafe.features", "Cafe", cafeId, cafeId, { ...flags, invoice });
  return { ...next, invoice };
}

// ── Announcements ──
export async function listAnnouncements() {
  const rows = await adminDb.announcement.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  return rows.map((a) => ({ id: a.id, title: a.title, body: a.body, plans: (a.audience as { plans?: string[] }).plans ?? [], publishedAt: a.publishedAt?.toISOString() ?? null, expiresAt: a.expiresAt?.toISOString() ?? null }));
}

export async function createAnnouncement(input: z.output<typeof announcementInput>, actor: Actor) {
  const a = await adminDb.announcement.create({
    data: { title: input.title, body: input.body, audience: { plans: input.plans }, publishedAt: new Date(), expiresAt: input.expiresOn ? istDayRange(input.expiresOn)!.to : null, createdById: actor.userId },
  });
  await audit(actor, "announcement.publish", "Announcement", a.id, null, { title: a.title });
  return { id: a.id };
}

export async function deleteAnnouncement(id: string, actor: Actor) {
  const r = await adminDb.announcement.deleteMany({ where: { id } });
  if (!r.count) throw ApiError.notFound("Announcement not found");
  await audit(actor, "announcement.delete", "Announcement", id, null);
}

// ── Support inbox ──
export async function supportInbox() {
  const rows = await adminDb.supportTicket.findMany({
    orderBy: [{ status: "asc" }, { updatedAt: "desc" }], take: 100,
    include: { cafe: { select: { id: true, name: true } }, createdBy: { select: { name: true, email: true } }, messages: { orderBy: { createdAt: "asc" } } },
  });
  return rows.map((t) => ({
    id: t.id, subject: t.subject, status: t.status, updatedAt: t.updatedAt.toISOString(), cafe: t.cafe, from: t.createdBy,
    messages: t.messages.map((m) => ({ id: m.id, body: m.body, fromAdmin: m.fromAdmin, at: m.createdAt.toISOString() })),
  }));
}

export async function answerTicket(id: string, body: string, status: "OPEN" | "PENDING" | "RESOLVED" | "CLOSED" | undefined, actor: Actor) {
  const t = await adminDb.supportTicket.findUnique({ where: { id }, select: { cafeId: true } });
  if (!t) throw ApiError.notFound("Ticket not found");
  await adminDb.$transaction(async (tx) => {
    await tx.ticketMessage.create({ data: { cafeId: t.cafeId, ticketId: id, authorId: actor.userId, fromAdmin: true, body } });
    await tx.supportTicket.update({ where: { id }, data: { status: status ?? "PENDING" } });
    await audit(actor, "ticket.reply", "SupportTicket", id, t.cafeId, { status: status ?? "PENDING" }, tx);
  });
}

// ── A café's data: export and removal ──
export async function exportCafe(cafeId: string, actor: Actor) {
  const cafe = await adminDb.cafe.findFirst({
    where: { id: cafeId },
    include: {
      users: { select: { id: true, name: true, email: true, phone: true, role: true, createdAt: true } },
      zones: true, tables: { omit: { token: true } }, categories: true, items: { include: { variants: true } }, modifierGroups: { include: { modifiers: true } },
      orders: { include: { items: { include: { modifiers: true } } } }, bills: { include: { payments: true } }, coupons: true, customers: true,
      feedback: true, reservations: { omit: { tokenHash: true } }, invoices: true, subscriptions: true,
    },
  });
  if (!cafe) throw ApiError.notFound("Café not found");
  await audit(actor, "cafe.export", "Cafe", cafeId, cafeId);
  // Payment gateway keys never leave the database, not even encrypted.
  const settings = { ...((cafe.settings ?? {}) as Record<string, unknown>) };
  delete settings.razorpay;
  return { exportedAt: new Date().toISOString(), cafe: { ...cafe, settings } };
}

/** Remove a suspended or rejected café: it disappears everywhere and guests' personal data is erased. */
export async function deleteCafe(cafeId: string, actor: Actor) {
  const cafe = await adminDb.cafe.findFirst({ where: { id: cafeId, deletedAt: null }, select: { status: true, name: true } });
  if (!cafe) throw ApiError.notFound("Café not found");
  if (cafe.status !== "SUSPENDED" && cafe.status !== "REJECTED") throw ApiError.conflict("Suspend the café before deleting it");
  await adminDb.$transaction(async (tx) => {
    await tx.cafe.update({ where: { id: cafeId }, data: { deletedAt: new Date() } });
    await tx.customer.updateMany({ where: { cafeId }, data: { name: null } });
    for (const c of await tx.customer.findMany({ where: { cafeId }, select: { id: true } })) await tx.customer.update({ where: { id: c.id }, data: { phone: `erased-${c.id}` } });
    await tx.reservation.updateMany({ where: { cafeId }, data: { guestName: "Erased", guestPhone: "erased", note: null } });
    await tx.bill.updateMany({ where: { cafeId }, data: { customerName: null, customerPhone: null } });
    for (const u of await tx.user.findMany({ where: { cafeId }, select: { id: true } })) {
      await tx.user.update({ where: { id: u.id }, data: { isActive: false, deletedAt: new Date(), email: `removed-${u.id}@removed.invalid`, phone: null, tokenVersion: { increment: 1 } } });
    }
    await audit(actor, "cafe.delete", "Cafe", cafeId, cafeId, { name: cafe.name }, tx);
  });
}
