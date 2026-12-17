"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, ChefHat, Clock, Flame, Volume2, VolumeX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveOrders } from "@/app/dashboard/orders/orders-board";
import { Button } from "@/components/ui/button";
import { PageHeader, ToastProvider, useToast } from "@/components/ui/kit";
import { api } from "@/lib/api-client";
import { minutesSince, type OrderAction, type OrderStatus } from "@/lib/order-rules";
import { cn } from "@/lib/utils";
import type { OrderView } from "@/server/orders/core";

const COLUMNS: { status: OrderStatus; title: string; tone: string }[] = [
  { status: "NEW", title: "New", tone: "border-cherry-300 bg-cherry-50/60" },
  { status: "PREPARING", title: "Preparing", tone: "border-blue-200 bg-blue-50/60" },
  { status: "READY", title: "Ready to serve", tone: "border-green-300 bg-green-50/60" },
];
const tName = (t: { number: number; label: string | null }) => t.label?.trim() || `Table ${t.number}`;

/** A short two-tone chime, made with the browser's own audio — no files to download. */
function chime() {
  try {
    const ctx = new AudioContext();
    [880, 1175].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.18;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.start(t); o.stop(t + 0.4);
    });
    setTimeout(() => ctx.close(), 1000);
  } catch { /* audio unavailable */ }
}

export function KdsBoard(props: { orders: OrderView[]; allowed: Record<OrderAction, boolean> }) {
  return (
    <ToastProvider>
      <Inner {...props} />
    </ToastProvider>
  );
}

function Inner({ orders, allowed }: { orders: OrderView[]; allowed: Record<OrderAction, boolean> }) {
  const router = useRouter();
  const toast = useToast();
  const [station, setStation] = useState<string>("all");
  const [sound, setSound] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [, tick] = useState(0);
  useLiveOrders();
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 20_000); return () => clearInterval(id); }, []);

  // Ring when a NEW order we haven't seen arrives.
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(orders.filter((o) => o.status === "NEW").map((o) => o.id));
    if (seen.current && sound && [...ids].some((id) => !seen.current!.has(id))) chime();
    seen.current = ids;
  }, [orders, sound]);

  const stations = useMemo(() => [...new Set(orders.flatMap((o) => o.items.map((i) => i.station).filter((s): s is string => !!s)))].sort(), [orders]);
  const visible = useMemo(() => orders
    .map((o) => ({ ...o, items: station === "all" ? o.items : o.items.filter((i) => i.station === station) }))
    .filter((o) => o.items.length > 0), [orders, station]);

  const move = async (o: OrderView, action: OrderAction) => {
    setBusy(o.id);
    try { await api(`/api/v1/orders/${o.id}`, { method: "PATCH", json: { action } }); router.refresh(); }
    catch (e) { toast("err", (e as Error).message); router.refresh(); } finally { setBusy(null); }
  };

  return (
    <div>
      <PageHeader
        title="Kitchen"
        sub={`${visible.filter((o) => o.status === "NEW").length} new · ${visible.filter((o) => o.status === "PREPARING").length} cooking`}
        actions={
          <Button variant={sound ? "primary" : "outline"} onClick={() => { setSound((s) => !s); if (!sound) chime(); }} aria-pressed={sound}>
            {sound ? <Volume2 /> : <VolumeX />} {sound ? "Sound on" : "Sound off"}
          </Button>
        }
      />

      {stations.length > 0 && (
        <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Station">
          {["all", ...stations].map((s) => (
            <button key={s} role="tab" aria-selected={station === s} onClick={() => setStation(s)}
              className={cn("rounded-full border px-4 py-1.5 text-sm font-semibold capitalize", station === s ? "border-cherry-600 bg-cherry-600 text-white" : "bg-card hover:bg-cream-200")}>{s === "all" ? "All stations" : s}</button>
          ))}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {COLUMNS.map((col) => {
          const list = visible.filter((o) => o.status === col.status);
          return (
            <section key={col.status} className={cn("min-h-60 rounded-2xl border-2 p-3", col.tone)} aria-label={col.title}>
              <h2 className="mb-3 flex items-center justify-between px-1 font-serif text-xl font-semibold">{col.title}<span className="rounded-full bg-card px-2.5 py-0.5 text-sm font-bold">{list.length}</span></h2>
              <ul className="space-y-3">
                <AnimatePresence initial={false}>
                  {list.map((o) => {
                    const mins = minutesSince(o.createdAt);
                    const late = mins >= 20, slow = mins >= 10;
                    return (
                      <motion.li key={o.id} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }}
                        className={cn("rounded-xl border-2 bg-card p-4 shadow-card", late ? "border-red-500" : slow ? "border-amber-400" : "border-transparent")}>
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-serif text-3xl leading-none font-bold">#{o.orderNo}</p>
                          <div className="text-right">
                            <p className="font-bold">{tName(o.table)}</p>
                            <p className={cn("inline-flex items-center gap-1 text-sm font-semibold", late ? "text-red-600" : slow ? "text-amber-700" : "text-muted-foreground")}>
                              {late ? <Flame className="size-3.5" /> : <Clock className="size-3.5" />}{mins < 1 ? "just now" : `${mins} min`}
                            </p>
                          </div>
                        </div>
                        <ul className="my-3 space-y-2">
                          {o.items.map((i) => (
                            <li key={i.id} className="text-lg leading-snug">
                              <b className="mr-1.5 inline-block min-w-7 rounded-md bg-ink-900 px-1.5 text-center text-white">{i.quantity}</b>
                              <span className="font-semibold">{i.name}</span>{i.variant ? <span className="font-semibold text-cherry-700"> · {i.variant}</span> : null}
                              {i.modifiers.length > 0 && <span className="block pl-9 text-base text-muted-foreground">+ {i.modifiers.join(", ")}</span>}
                              {i.note && <span className="block pl-9 text-base font-semibold text-cherry-700">“{i.note}”</span>}
                            </li>
                          ))}
                        </ul>
                        {o.note && <p className="mb-3 rounded-lg bg-gold-50 px-3 py-2 text-sm font-semibold text-gold-600">Note: {o.note}</p>}
                        <div className="flex gap-2">
                          {o.status === "NEW" && allowed.start && <Button size="lg" className="flex-1" disabled={busy === o.id} onClick={() => move(o, "start")}><ChefHat /> Start</Button>}
                          {(o.status === "NEW" || o.status === "PREPARING") && allowed.ready && <Button size="lg" className="flex-1" variant={o.status === "NEW" ? "outline" : "primary"} disabled={busy === o.id} onClick={() => move(o, "ready")}><Check /> Ready</Button>}
                          {o.status === "READY" && (allowed.serve
                            ? <Button size="lg" className="flex-1" disabled={busy === o.id} onClick={() => move(o, "serve")}><Check /> Served</Button>
                            : <p className="w-full py-2 text-center text-sm font-semibold text-green-800">Waiting for the waiter</p>)}
                        </div>
                      </motion.li>
                    );
                  })}
                </AnimatePresence>
                {list.length === 0 && <li className="py-10 text-center text-sm text-muted-foreground">Nothing here</li>}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
