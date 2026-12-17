import { db, tenantTx } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { currentSubscription } from "./plan";

/** Guests (customers & reviews) and help (support tickets & platform announcements). */

export async function listCustomers(q?: string) {
  const term = q?.trim();
  const rows = await db.customer.findMany({
    where: term ? { OR: [{ phone: { contains: term.replace(/\s/g, "") } }, { name: { contains: term, mode: "insensitive" } }] } : {},
    orderBy: [{ visits: "desc" }, { lastVisitAt: "desc" }],
    take: 200,
  });
  const [total, repeat] = await Promise.all([db.customer.count(), db.customer.count({ where: { visits: { gt: 1 } } })]);
  return {
    total, repeat,
    customers: rows.map((c) => ({ id: c.id, name: c.name, phone: c.phone, visits: c.visits, points: c.loyaltyPoints, lastVisitAt: c.lastVisitAt?.toISOString() ?? null })),
  };
}

export async function listFeedback() {
  const [rows, agg] = await Promise.all([
    db.feedback.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { session: { select: { table: { select: { number: true } } } }, customer: { select: { name: true, phone: true } } } }),
    db.feedback.aggregate({ _avg: { rating: true }, _count: { _all: true } }),
  ]);
  return {
    average: agg._avg.rating ? Math.round(agg._avg.rating * 10) / 10 : null,
    count: agg._count._all,
    reviews: rows.map((f) => ({
      id: f.id, rating: f.rating, comment: f.comment, reply: f.reply, at: f.createdAt.toISOString(),
      table: f.session?.table.number ?? null, guest: f.customer?.name ?? f.customer?.phone ?? null,
    })),
  };
}

export async function replyFeedback(id: string, reply: string) {
  const r = await db.feedback.updateMany({ where: { id }, data: { reply } });
  if (!r.count) throw ApiError.notFound("Review not found");
}

// ── Support tickets ──
export async function listTickets() {
  const rows = await db.supportTicket.findMany({ orderBy: { updatedAt: "desc" }, take: 50, include: { messages: { orderBy: { createdAt: "asc" } } } });
  return rows.map((t) => ({
    id: t.id, subject: t.subject, status: t.status, updatedAt: t.updatedAt.toISOString(),
    messages: t.messages.map((m) => ({ id: m.id, body: m.body, fromAdmin: m.fromAdmin, at: m.createdAt.toISOString() })),
  }));
}

export async function createTicket(userId: string, subject: string, body: string) {
  if ((await db.supportTicket.count({ where: { status: { in: ["OPEN", "PENDING"] } } })) >= 20) throw ApiError.conflict("You have many open tickets already. Reply on one of those instead.");
  return tenantTx(async (tx) => {
    const t = await tx.supportTicket.create({ data: { createdById: userId, subject }, select: { id: true } });
    await tx.ticketMessage.create({ data: { ticketId: t.id, authorId: userId, body } });
    return t;
  });
}

export async function replyTicket(userId: string, ticketId: string, body: string) {
  await tenantTx(async (tx) => {
    const t = await tx.supportTicket.findFirst({ where: { id: ticketId }, select: { status: true } });
    if (!t) throw ApiError.notFound("Ticket not found");
    if (t.status === "CLOSED") throw ApiError.conflict("This ticket is closed. Please open a new one.");
    await tx.ticketMessage.create({ data: { ticketId, authorId: userId, body } });
    await tx.supportTicket.update({ where: { id: ticketId }, data: { status: "OPEN" } });
  });
}

/** Platform announcements this café should see right now. */
export async function activeAnnouncements() {
  const now = new Date();
  const rows = await db.announcement.findMany({
    where: { publishedAt: { lte: now }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    orderBy: { publishedAt: "desc" },
    take: 10,
  });
  const plan = rows.length ? (await currentSubscription())?.plan.code : undefined;
  return rows
    .filter((a) => {
      const plans = (a.audience as { plans?: string[] } | null)?.plans;
      return !plans?.length || (!!plan && plans.includes(plan));
    })
    .slice(0, 3)
    .map((a) => ({ id: a.id, title: a.title, body: a.body }));
}
