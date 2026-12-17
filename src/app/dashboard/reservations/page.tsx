import type { Metadata } from "next";
import { istParts, istToDate, todayIST } from "@/lib/reservation-rules";
import { requirePage } from "@/server/auth/page-guard";
import { db } from "@/server/db/client";
import { runWithTenant } from "@/server/db/context";
import { listReservations } from "@/server/owner/reservations";
import { listTables } from "@/server/owner/tables";
import { ReservationsBoard } from "./reservations-board";

export const metadata: Metadata = { title: "Reservations" };
export const dynamic = "force-dynamic";

export default async function ReservationsPage({ searchParams }: PageProps<"/dashboard/reservations">) {
  const p = await requirePage({ permission: "reservations.manage" });
  const sp = await searchParams;
  const raw = typeof sp.date === "string" ? sp.date : "";
  const date = istToDate(raw, "00:00") ? raw : todayIST();

  const data = await runWithTenant({ cafeId: p.cafeId!, actorType: "user", actorId: p.userId }, async () => ({
    rows: await listReservations({ date }),
    tables: (await listTables()).tables.filter((t) => t.isActive).map((t) => ({ id: t.id, number: t.number, label: t.label, capacity: t.capacity })),
    cafe: await db.cafe.findFirstOrThrow({ select: { slug: true } }),
  }));
  return <ReservationsBoard date={date} today={istParts(new Date()).date} slug={data.cafe.slug} tables={data.tables} rows={JSON.parse(JSON.stringify(data.rows))} />;
}
