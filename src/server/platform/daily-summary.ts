import { formatINR } from "@/lib/money";
import { todayIST } from "@/lib/reservation-rules";
import { adminDb } from "@/server/db/client";
import { runWithTenant } from "@/server/db/context";
import { notify } from "@/server/notify";
import { salesReport } from "@/server/owner/reports";

/** Tell each owner how the day went. Safe to run twice: a café gets one summary per day. */
export async function sendDailySummaries(date = todayIST()) {
  const cafes = await adminDb.cafe.findMany({
    where: { status: "APPROVED", deletedAt: null },
    select: { id: true, name: true, users: { where: { role: "OWNER", deletedAt: null, isActive: true }, take: 1, select: { id: true, email: true, phone: true } } },
  });
  let sent = 0;
  for (const cafe of cafes) {
    const owner = cafe.users[0];
    if (!owner) continue;
    const already = await adminDb.notification.findFirst({ where: { cafeId: cafe.id, template: "daily.summary", payload: { path: ["date"], equals: date } }, select: { id: true } });
    if (already) continue;
    const r = await runWithTenant({ cafeId: cafe.id, actorType: "system" }, () => salesReport({ from: date, to: date }));
    if (!r.summary.bills && !r.summary.orders) continue;
    const top = r.items.slice(0, 3).map((i) => `${i.name} ×${i.qty}`).join(", ");
    const body = `${cafe.name}, ${date}: sales ${formatINR(r.summary.sales)} from ${r.summary.bills} bill(s), ${r.summary.orders} order(s).${top ? ` Top: ${top}.` : ""}`;
    const base = { template: "daily.summary", subject: `Your day at ${cafe.name}`, body, cafeId: cafe.id, userId: owner.id, payload: { date } };
    await notify({ ...base, channel: "EMAIL", to: owner.email });
    if (owner.phone) await notify({ ...base, channel: "WHATSAPP", to: owner.phone });
    sent++;
  }
  return { date, cafes: sent };
}
