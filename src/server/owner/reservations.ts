import { RESERVATION_TRANSITIONS, availableReservationActions, istDayRange, istParts, type ReservationAction } from "@/lib/reservation-rules";
import { db } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { notify } from "@/server/notify";

export async function listReservations(opts: { date?: string; status?: string }) {
  const range = opts.date ? istDayRange(opts.date) : null;
  if (opts.date && !range) throw ApiError.badRequest("Invalid date");
  const rows = await db.reservation.findMany({
    where: {
      ...(range ? { startsAt: { gte: range.from, lt: range.to } } : { endsAt: { gt: new Date() } }),
      ...(opts.status ? { status: opts.status as never } : {}),
    },
    orderBy: { startsAt: "asc" },
    take: 300,
    include: { table: { select: { number: true, label: true } } },
  });
  return rows.map((r) => ({
    id: r.id, guestName: r.guestName, guestPhone: r.guestPhone, partySize: r.partySize, status: r.status, note: r.note, declineReason: r.declineReason,
    startsAt: r.startsAt, endsAt: r.endsAt, time: istParts(r.startsAt).time, date: istParts(r.startsAt).date, table: r.table, actions: availableReservationActions(r.status),
  }));
}

export async function actOnReservation(id: string, action: ReservationAction, reason: string | undefined) {
  const rule = RESERVATION_TRANSITIONS[action];
  if (rule.needsReason && !reason) throw ApiError.badRequest("Please give the guest a reason");
  const current = await db.reservation.findFirst({ where: { id }, include: { cafe: { select: { name: true } }, table: { select: { number: true } } } });
  if (!current) throw ApiError.notFound("Reservation not found");
  // Conditional update: two staff clicking at once can't both win.
  const res = await db.reservation.updateMany({
    where: { id, status: { in: rule.from } },
    data: { status: rule.to, ...(action === "decline" ? { declineReason: reason } : {}) },
  });
  if (res.count !== 1) throw ApiError.conflict(`This booking is already ${current.status.toLowerCase().replace("_", " ")}`);

  const p = istParts(current.startsAt);
  const when = `${p.date} ${p.time}`;
  const text: Partial<Record<ReservationAction, string>> = {
    confirm: `Good news! ${current.cafe.name} confirmed your table ${current.table.number} for ${when} IST.`,
    decline: `Sorry, ${current.cafe.name} couldn't take your booking for ${when} IST. ${reason ?? ""}`.trim(),
    cancel: `${current.cafe.name} cancelled your booking for ${when} IST. We're sorry — please call them to rebook.`,
  };
  if (text[action]) await notify({ channel: "SMS", template: `reservation.${action}`, to: current.guestPhone, body: text[action]!, cafeId: current.cafeId });
  return { id, status: rule.to };
}
