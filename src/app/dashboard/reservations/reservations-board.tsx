"use client";

import { AnimatePresence, motion } from "framer-motion";
import { CalendarCheck, ChevronLeft, ChevronRight, Phone, Plus, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Empty, Field, inputCls, Modal, PageHeader, Select, Textarea, ToastProvider, useToast } from "@/components/ui/kit";
import { api } from "@/lib/api-client";
import type { ReservationAction } from "@/lib/reservation-rules";
import { cn } from "@/lib/utils";

interface Row {
  id: string; guestName: string; guestPhone: string; partySize: number; status: string; note: string | null; declineReason: string | null;
  time: string; date: string; table: { number: number; label: string | null }; actions: ReservationAction[];
}
interface TableOpt { id: string; number: number; label: string | null; capacity: number }

const STATUS: Record<string, string> = {
  PENDING: "bg-amber-100 text-amber-900", CONFIRMED: "bg-green-100 text-green-800", SEATED: "bg-blue-100 text-blue-800",
  COMPLETED: "bg-cream-300 text-ink-500", DECLINED: "bg-cherry-100 text-cherry-800", CANCELLED: "bg-cream-300 text-ink-500", NO_SHOW: "bg-cherry-100 text-cherry-800",
};
const ACTION_LABEL: Record<ReservationAction, string> = { confirm: "Confirm", decline: "Decline", cancel: "Cancel", seat: "Seat now", complete: "Complete", no_show: "No-show" };

const shift = (date: string, days: number) => new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10) + days)).toISOString().slice(0, 10);
const pretty = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

export function ReservationsBoard(props: { date: string; today: string; slug: string; tables: TableOpt[]; rows: Row[] }) {
  return (
    <ToastProvider>
      <Inner {...props} />
    </ToastProvider>
  );
}

function Inner({ date, today, slug, tables, rows }: { date: string; today: string; slug: string; tables: TableOpt[]; rows: Row[] }) {
  const router = useRouter();
  const toast = useToast();
  const [declining, setDeclining] = useState<Row | null>(null);
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<"ALL" | "OPEN">("ALL");

  // New requests show up without a manual reload.
  useEffect(() => {
    const id = setInterval(() => document.visibilityState === "visible" && router.refresh(), 20_000);
    return () => clearInterval(id);
  }, [router]);

  const go = (d: string) => router.push(`/dashboard/reservations?date=${d}`);
  const act = async (r: Row, action: ReservationAction, reason?: string) => {
    if ((action === "cancel" || action === "no_show") && !confirm(`${ACTION_LABEL[action]} ${r.guestName}'s booking?`)) return;
    try {
      await api(`/api/v1/reservations/${r.id}`, { method: "PATCH", json: { action, reason } });
      toast("ok", action === "confirm" ? "Confirmed — the guest has been told" : "Updated");
      router.refresh();
      return true;
    } catch (e) { toast("err", (e as Error).message); return false; }
  };

  const shown = useMemo(() => rows.filter((r) => filter === "ALL" || ["PENDING", "CONFIRMED", "SEATED"].includes(r.status)), [rows, filter]);
  const pending = rows.filter((r) => r.status === "PENDING").length;
  const guests = rows.filter((r) => ["PENDING", "CONFIRMED", "SEATED"].includes(r.status)).reduce((n, r) => n + r.partySize, 0);

  return (
    <div>
      <PageHeader title="Reservations" sub={`${pretty(date)}${date === today ? " · today" : ""}`} actions={<Button onClick={() => setAdding(true)} disabled={tables.length === 0}><Plus /> New booking</Button>} />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="inline-flex items-center rounded-lg border bg-card">
          <button aria-label="Previous day" className="p-2.5 hover:bg-cream-200" onClick={() => go(shift(date, -1))}><ChevronLeft className="size-4" /></button>
          <input type="date" value={date} onChange={(e) => e.target.value && go(e.target.value)} className="h-10 bg-transparent px-2 text-sm font-semibold outline-none" aria-label="Date" />
          <button aria-label="Next day" className="p-2.5 hover:bg-cream-200" onClick={() => go(shift(date, 1))}><ChevronRight className="size-4" /></button>
        </div>
        {date !== today && <Button variant="outline" size="sm" onClick={() => go(today)}>Today</Button>}
        <div className="ml-auto flex items-center gap-4 text-sm">
          {pending > 0 && <span className="rounded-full bg-amber-100 px-3 py-1 font-bold text-amber-900">{pending} to answer</span>}
          <span className="text-muted-foreground"><b className="text-foreground">{guests}</b> guests expected</span>
          <div className="inline-flex rounded-lg border bg-cream-200 p-0.5">
            {(["ALL", "OPEN"] as const).map((f) => (
              <button key={f} onClick={() => setFilter(f)} className={cn("rounded-md px-3 py-1 text-sm font-semibold", filter === f ? "bg-card text-cherry-700 shadow-sm" : "text-ink-500")}>{f === "ALL" ? "All" : "Active"}</button>
            ))}
          </div>
        </div>
      </div>

      {shown.length === 0 ? (
        <Empty icon={<CalendarCheck className="size-6" />} title="No bookings for this day" sub={`Guests can book from your public page (/c/${slug}). You can also add phone bookings here.`} />
      ) : (
        <ul className="space-y-3">
          <AnimatePresence initial={false}>
            {shown.map((r) => (
              <motion.li key={r.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                className={cn("flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border bg-card p-4 shadow-card", r.status === "PENDING" && "border-amber-300 bg-amber-50/40")}>
                <div className="w-20 shrink-0 text-center"><p className="font-serif text-2xl font-semibold">{r.time}</p></div>
                <div className="min-w-0 flex-1 basis-56">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">{r.guestName}
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold uppercase", STATUS[r.status])}>{r.status.replace("_", " ").toLowerCase()}</span></p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-1"><Users className="size-3.5" /> {r.partySize} · {r.table.label || `Table ${r.table.number}`}</span>
                    <a href={`tel:${r.guestPhone}`} className="inline-flex items-center gap-1 hover:text-primary"><Phone className="size-3.5" /> {r.guestPhone}</a>
                  </p>
                  {r.note && <p className="mt-1 text-sm italic">“{r.note}”</p>}
                  {r.declineReason && <p className="mt-1 text-xs text-muted-foreground">Declined: {r.declineReason}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {r.actions.map((a) => (
                    <Button key={a} size="sm" variant={a === "confirm" || a === "seat" ? "primary" : a === "decline" || a === "cancel" || a === "no_show" ? "outline" : "secondary"}
                      onClick={() => (a === "decline" ? setDeclining(r) : act(r, a))}>{ACTION_LABEL[a]}</Button>
                  ))}
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      <DeclineModal row={declining} onClose={() => setDeclining(null)} onSubmit={async (reason) => { if (declining && (await act(declining, "decline", reason))) setDeclining(null); }} />
      <NewBooking key={String(adding)} open={adding} slug={slug} tables={tables} date={date} onClose={() => setAdding(false)} onDone={() => router.refresh()} />
    </div>
  );
}

function DeclineModal({ row, onClose, onSubmit }: { row: Row | null; onClose: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <Modal open={!!row} onClose={onClose} title={`Decline ${row?.guestName ?? ""}`}>
      <p className="mb-3 text-sm text-muted-foreground">The guest gets this reason by SMS.</p>
      <div className="mb-3 flex flex-wrap gap-2">
        {["We're fully booked at that time.", "We're closed for a private event.", "That table isn't available — please try another time."].map((s) => (
          <button key={s} className="rounded-full border px-3 py-1 text-xs font-semibold hover:bg-cream-200" onClick={() => setReason(s)}>{s}</button>
        ))}
      </div>
      <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Reason" />
      <div className="mt-4 flex justify-end"><Button disabled={reason.trim().length < 3} onClick={() => onSubmit(reason.trim())}>Decline booking</Button></div>
    </Modal>
  );
}

function NewBooking({ open, slug, tables, date, onClose, onDone }: { open: boolean; slug: string; tables: TableOpt[]; date: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ date, time: "19:00", party: "2", tableId: "", guestName: "", guestPhone: "", note: "" });
  const [busyTables, setBusyTables] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));

  useEffect(() => {
    if (!open || !/^\d{2}:\d{2}$/.test(f.time)) return;
    let live = true;
    api<{ tables: { id: string; state: string }[] }>(`/api/public/cafes/${slug}?date=${f.date}&time=${f.time}&party=${f.party || 1}`)
      .then((p) => live && setBusyTables(Object.fromEntries(p.tables.filter((t) => t.state !== "free").map((t) => [t.id, t.state]))))
      .catch(() => undefined);
    return () => { live = false; };
  }, [open, slug, f.date, f.time, f.party]);

  const times = Array.from({ length: 4 * 17 }, (_, i) => { const m = 8 * 60 + i * 15; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; });

  const save = async () => {
    setBusy(true);
    try {
      await api("/api/v1/reservations", { json: { tableId: f.tableId, guestName: f.guestName, guestPhone: f.guestPhone, partySize: Number(f.party), date: f.date, time: f.time, note: f.note || null } });
      toast("ok", "Booking added and confirmed");
      onDone(); onClose();
    } catch (e) { toast("err", (e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title="New booking">
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-3">
          <Field label="Date"><input type="date" className={inputCls} value={f.date} onChange={(e) => set("date", e.target.value)} /></Field>
          <Field label="Time"><Select value={f.time} onChange={(e) => set("time", e.target.value)}>{times.map((t) => <option key={t}>{t}</option>)}</Select></Field>
          <Field label="Guests"><input className={inputCls} inputMode="numeric" value={f.party} onChange={(e) => set("party", e.target.value.replace(/\D/g, ""))} /></Field>
        </div>
        <Field label="Table">
          <Select value={f.tableId} onChange={(e) => set("tableId", e.target.value)}>
            <option value="">Choose a table…</option>
            {tables.map((t) => {
              const st = busyTables[t.id];
              return <option key={t.id} value={t.id} disabled={!!st}>{t.label || `Table ${t.number}`} · seats {t.capacity}{st === "booked" ? " — booked" : st === "too_small" ? " — too small" : ""}</option>;
            })}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Guest name"><input className={inputCls} value={f.guestName} onChange={(e) => set("guestName", e.target.value)} /></Field>
          <Field label="Phone"><input className={inputCls} inputMode="tel" value={f.guestPhone} onChange={(e) => set("guestPhone", e.target.value)} placeholder="98450 12345" /></Field>
        </div>
        <Field label="Note (optional)"><Textarea value={f.note} onChange={(e) => set("note", e.target.value)} maxLength={200} placeholder="Birthday, high chair, near window…" /></Field>
        <div className="flex justify-end"><Button onClick={save} disabled={busy || !f.tableId || f.guestName.trim().length < 2 || f.guestPhone.replace(/\D/g, "").length < 10}>{busy ? "Saving…" : "Add booking"}</Button></div>
      </div>
    </Modal>
  );
}
