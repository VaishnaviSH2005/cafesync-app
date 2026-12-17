import { istDayRange, istParts, todayIST } from "@/lib/reservation-rules";
import { db } from "@/server/db/client";
import { publicUrl } from "@/server/storage";

/** Everything the owner's home screen shows, in one place. */
export async function getOverview() {
  const today = istDayRange(todayIST())!;
  const [cafe, cats, items, soldOut, tables, placed, photos, resToday, upcoming, pending, orders, activeOrders] = await Promise.all([
    db.cafe.findFirstOrThrow({ select: { slug: true, name: true, logoUrl: true, coverUrl: true, openingHours: true, phones: true } }),
    db.menuCategory.count({ where: { deletedAt: null } }),
    db.menuItem.count({ where: { deletedAt: null } }),
    db.menuItem.count({ where: { deletedAt: null, OR: [{ isAvailable: false }, { stockCount: 0 }] } }),
    db.table.count({ where: { deletedAt: null } }),
    db.table.count({ where: { deletedAt: null, posX: { not: null } } }),
    db.cafePhoto.count(),
    db.reservation.count({ where: { startsAt: { gte: today.from, lt: today.to }, status: { in: ["PENDING", "CONFIRMED", "SEATED"] } } }),
    db.reservation.findMany({ where: { endsAt: { gt: new Date() }, status: { in: ["PENDING", "CONFIRMED"] } }, orderBy: { startsAt: "asc" }, take: 5, include: { table: { select: { number: true } } } }),
    db.reservation.count({ where: { status: "PENDING", endsAt: { gt: new Date() } } }),
    db.order.count({ where: { createdAt: { gte: today.from } } }),
    db.order.count({ where: { status: { in: ["PENDING_CONFIRMATION", "NEW", "PREPARING", "READY"] } } }),
  ]);

  const checklist = [
    { id: "logo", label: "Add your logo and cover photo", done: !!cafe.logoUrl && !!cafe.coverUrl, href: "/dashboard/profile" },
    { id: "menu", label: "Build your menu (at least 5 items)", done: items >= 5, href: "/dashboard/menu" },
    { id: "tables", label: "Add your tables", done: tables > 0, href: "/dashboard/tables" },
    { id: "floor", label: "Place every table on the floor plan", done: tables > 0 && placed === tables, href: "/dashboard/tables" },
    { id: "gallery", label: "Add 3+ photos of your café", done: photos >= 3, href: "/dashboard/profile" },
    { id: "qr", label: "Print the QR codes and put them on the tables", done: false, href: "/dashboard/tables/qr", manual: true },
  ];
  return {
    cafe: { slug: cafe.slug, name: cafe.name, logo: publicUrl(cafe.logoUrl) },
    stats: { categories: cats, items, soldOut, tables, tablesPlaced: placed, photos, reservationsToday: resToday, pendingReservations: pending, ordersToday: orders, activeOrders },
    upcoming: upcoming.map((r) => ({ id: r.id, guestName: r.guestName, partySize: r.partySize, status: r.status, table: r.table.number, ...istParts(r.startsAt) })),
    checklist,
    progress: Math.round((checklist.filter((c) => c.done).length / checklist.length) * 100),
  };
}
