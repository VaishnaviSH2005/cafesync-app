import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { istParts } from "@/lib/reservation-rules";
import { reservationByToken } from "@/server/platform/public-cafe";
import { ManageBooking } from "./manage-booking";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your booking", robots: { index: false, follow: false } };

const isPast = (d: Date) => d.getTime() < Date.now();

export default async function BookingPage({ params }: PageProps<"/r/[token]">) {
  const { token } = await params;
  const r = await reservationByToken(token);
  if (!r) notFound();
  const p = istParts(r.startsAt);
  return (
    <ManageBooking
      token={token}
      b={{
        status: r.status, guestName: r.guestName, partySize: r.partySize, date: p.date, time: p.time,
        table: r.table.label?.trim() || `Table ${r.table.number}`, note: r.note, declineReason: r.declineReason,
        cafe: { name: r.cafe.name, slug: r.cafe.slug, phone: r.cafe.phones[0] ?? null, address: [r.cafe.addressLine, r.cafe.locality].filter(Boolean).join(", ") },
        past: isPast(r.startsAt),
      }}
    />
  );
}
