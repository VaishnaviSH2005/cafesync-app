"use client";

import { CalendarCheck, Loader2, MapPin, Phone, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

interface Booking {
  status: string; guestName: string; partySize: number; date: string; time: string; table: string; note: string | null; declineReason: string | null;
  cafe: { name: string; slug: string; phone: string | null; address: string }; past: boolean;
}

const HEAD: Record<string, { title: string; cls: string }> = {
  PENDING: { title: "Waiting for the café to confirm", cls: "bg-amber-100 text-amber-900" },
  CONFIRMED: { title: "Your table is confirmed", cls: "bg-green-100 text-green-800" },
  SEATED: { title: "Enjoy your meal!", cls: "bg-blue-100 text-blue-800" },
  COMPLETED: { title: "Thanks for visiting", cls: "bg-cream-300 text-ink-700" },
  DECLINED: { title: "The café couldn't take this booking", cls: "bg-cherry-100 text-cherry-800" },
  CANCELLED: { title: "This booking was cancelled", cls: "bg-cream-300 text-ink-700" },
  NO_SHOW: { title: "Marked as no-show", cls: "bg-cherry-100 text-cherry-800" },
};

const fmt12 = (t: string) => { const h = Number(t.slice(0, 2)); return `${h % 12 || 12}:${t.slice(3, 5)} ${h < 12 ? "AM" : "PM"}`; };

export function ManageBooking({ token, b }: { token: string; b: Booking }) {
  const [status, setStatus] = useState(b.status);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const head = HEAD[status] ?? HEAD.PENDING;
  const canCancel = (status === "PENDING" || status === "CONFIRMED") && !b.past;
  const when = new Date(`${b.date}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

  const cancel = async () => {
    if (!confirm("Cancel this booking? The table will be released.")) return;
    setBusy(true); setErr("");
    try { await api(`/api/public/reservations/${token}/cancel`, { json: {} }); setStatus("CANCELLED"); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-background px-5 py-8">
      <div className="mx-auto max-w-md space-y-5">
        <Link href={`/c/${b.cafe.slug}`} aria-label="Back to café"><Brand /></Link>
        <div className="overflow-hidden rounded-2xl border bg-card shadow-card">
          <div className={cn("px-6 py-4 text-center font-semibold", head.cls)} role="status">{head.title}</div>
          <div className="space-y-4 p-6">
            <div className="text-center">
              <p className="font-serif text-3xl font-semibold">{b.cafe.name}</p>
              <p className="mt-1 flex items-center justify-center gap-1.5 text-sm text-muted-foreground"><MapPin className="size-3.5" /> {b.cafe.address}</p>
            </div>
            <dl className="divide-y rounded-xl border text-[15px]">
              <div className="flex items-center justify-between px-4 py-3"><dt className="flex items-center gap-2 text-muted-foreground"><CalendarCheck className="size-4" /> When</dt><dd className="text-right font-semibold">{when}<br />{fmt12(b.time)}</dd></div>
              <div className="flex items-center justify-between px-4 py-3"><dt className="flex items-center gap-2 text-muted-foreground"><Users className="size-4" /> Table</dt><dd className="font-semibold">{b.table} · {b.partySize} guest{b.partySize === 1 ? "" : "s"}</dd></div>
              <div className="flex items-center justify-between px-4 py-3"><dt className="text-muted-foreground">Name</dt><dd className="font-semibold">{b.guestName}</dd></div>
              {b.note && <div className="px-4 py-3"><dt className="text-muted-foreground">Your note</dt><dd className="italic">“{b.note}”</dd></div>}
            </dl>
            {status === "DECLINED" && b.declineReason && <p className="rounded-lg bg-cherry-50 px-4 py-3 text-sm text-cherry-900">{b.declineReason}</p>}
            {err && <p role="alert" className="rounded-lg bg-cherry-50 px-4 py-2.5 text-sm font-medium text-cherry-800">{err}</p>}
            {canCancel && <Button variant="outline" className="w-full" onClick={cancel} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Cancel booking</Button>}
            {b.cafe.phone && <a href={`tel:${b.cafe.phone}`} className="flex items-center justify-center gap-2 text-sm font-semibold text-primary hover:underline"><Phone className="size-4" /> Call {b.cafe.phone}</a>}
          </div>
        </div>
        <p className="text-center text-sm text-muted-foreground">Keep this page&apos;s link to check or cancel your booking later.</p>
      </div>
    </div>
  );
}
