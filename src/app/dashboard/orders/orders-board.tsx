"use client";

import { AnimatePresence, motion } from "framer-motion";
import { BellRing, Check, ChefHat, Clock, IndianRupee, Loader2, Phone, Plus, Receipt, ShoppingBag, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { MenuView, type PublicMenuCategory, type PublicMenuItem } from "@/components/menu-view";
import { addLine, cartCount, cartTotal, lineKey, needsChoices, type CartLine } from "@/components/ordering/cart";
import { ItemCustomizer } from "@/components/ordering/item-customizer";
import { Button } from "@/components/ui/button";
import { Empty, Field, inputCls, Modal, PageHeader, Select, Textarea, ToastProvider, useToast } from "@/components/ui/kit";
import { api } from "@/lib/api-client";
import { formatINR } from "@/lib/money";
import { availableOrderActions, minutesSince, STATUS_LABEL, type OrderAction, type OrderStatus } from "@/lib/order-rules";
import { cn } from "@/lib/utils";
import type { OrderView } from "@/server/orders/core";

interface Req { id: string; type: "CALL_WAITER" | "REQUEST_BILL" | "PAID_UPI"; createdAt: string; table: { number: number; label: string | null } }
interface Props {
  scope: "active" | "today"; orders: OrderView[]; phones: Record<string, string>; requests: Req[]; canOrder: boolean;
  allowed: Record<OrderAction, boolean>; tables: { id: string; number: number; label: string | null }[]; menu: PublicMenuCategory[];
}

const LABEL: Record<OrderAction, string> = { accept: "Accept", start: "Start cooking", ready: "Mark ready", serve: "Served", cancel: "Cancel" };
const BADGE: Record<string, string> = {
  PENDING_CONFIRMATION: "bg-amber-100 text-amber-900", NEW: "bg-cherry-50 text-cherry-800", PREPARING: "bg-blue-100 text-blue-800",
  READY: "bg-green-100 text-green-800", SERVED: "bg-cream-300 text-ink-500", CANCELLED: "bg-cream-300 text-ink-500",
};
const tName = (t: { number: number; label: string | null }) => t.label?.trim() || `Table ${t.number}`;

export function OrdersBoard(props: Props) {
  return (
    <ToastProvider>
      <Inner {...props} />
    </ToastProvider>
  );
}

/** Refresh the page's data whenever the server says the orders changed. */
export function useLiveOrders() {
  const router = useRouter();
  useEffect(() => {
    const es = new EventSource("/api/v1/orders/stream");
    es.addEventListener("changed", () => router.refresh());
    const poll = setInterval(() => document.visibilityState === "visible" && router.refresh(), 30_000); // safety net
    return () => { es.close(); clearInterval(poll); };
  }, [router]);
}

function Inner({ scope, orders, phones, requests, canOrder, allowed, tables, menu }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [cancelling, setCancelling] = useState<OrderView | null>(null);
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, tick] = useState(0);
  useLiveOrders();
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(id); }, []); // keeps "5 min ago" honest

  const act = async (o: OrderView, action: OrderAction, reason?: string) => {
    setBusyId(o.id);
    try { await api(`/api/v1/orders/${o.id}`, { method: "PATCH", json: { action, reason } }); router.refresh(); return true; }
    catch (e) { toast("err", (e as Error).message); router.refresh(); return false; }
    finally { setBusyId(null); }
  };

  const waiting = orders.filter((o) => o.status === "PENDING_CONFIRMATION").length;

  return (
    <div>
      <PageHeader
        title="Orders"
        sub={scope === "active" ? `${orders.length} in progress${waiting ? ` · ${waiting} waiting for you` : ""}` : `${orders.length} today`}
        actions={
          <>
            <div className="inline-flex rounded-lg border bg-cream-200 p-0.5 text-sm font-semibold">
              {([["active", "In progress"], ["today", "Today"]] as const).map(([k, l]) => (
                <Link key={k} href={`/dashboard/orders?scope=${k}`} className={cn("rounded-md px-3.5 py-1.5", scope === k ? "bg-card text-cherry-700 shadow-sm" : "text-ink-500")}>{l}</Link>
              ))}
            </div>
            {canOrder && <Button onClick={() => setAdding(true)} disabled={tables.length === 0}><Plus /> New order</Button>}
          </>
        }
      />

      {requests.length > 0 && (
        <ul className="mb-5 flex flex-wrap gap-2" aria-label="Table requests">
          {requests.map((r) => (
            <li key={r.id} className="flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 py-2 pr-2 pl-4 text-sm font-semibold text-amber-900">
              {r.type === "CALL_WAITER" ? <BellRing className="size-4" /> : r.type === "PAID_UPI" ? <IndianRupee className="size-4" /> : <Receipt className="size-4" />}
              {tName(r.table)} · {r.type === "CALL_WAITER" ? "needs a waiter" : r.type === "PAID_UPI" ? "says they paid by UPI — check your UPI app, then record it in Billing" : "wants the bill"}
              <Button size="sm" variant="outline" onClick={() => api(`/api/v1/service-requests/${r.id}`, { method: "PATCH", json: {} }).then(() => router.refresh()).catch((e) => toast("err", e.message))}>Done</Button>
            </li>
          ))}
        </ul>
      )}

      {orders.length === 0 ? (
        <Empty icon={<ShoppingBag className="size-6" />} title={scope === "active" ? "No orders in progress" : "No orders yet today"} sub="New orders from your table QR codes appear here instantly." />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          <AnimatePresence initial={false}>
            {orders.map((o) => {
              const acts = availableOrderActions(o.status as OrderStatus).filter((a) => allowed[a]);
              const mins = minutesSince(o.createdAt);
              const live = !["SERVED", "CANCELLED"].includes(o.status);
              return (
                <motion.li key={o.id} layout initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
                  className={cn("flex flex-col rounded-2xl border bg-card p-4 shadow-card", o.status === "PENDING_CONFIRMATION" && "border-amber-300 bg-amber-50/40", !live && "opacity-70")}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-serif text-2xl font-semibold">#{o.orderNo} <span className="text-lg text-muted-foreground">· {tName(o.table)}</span></p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground"><Clock className="size-3" /> {mins < 1 ? "just now" : `${mins} min ago`}{o.source === "STAFF" ? " · by staff" : ""}{o.placedByName && o.source === "CUSTOMER" ? ` · ${o.placedByName}` : ""}</p>
                      {phones[o.id] && <a href={`tel:${phones[o.id]}`} className="mt-0.5 inline-flex items-center gap-1.5 text-xs font-semibold text-cherry-700 hover:underline"><Phone className="size-3" /> {phones[o.id]}</a>}
                    </div>
                    <span className={cn("rounded-full px-3 py-1 text-xs font-bold", BADGE[o.status])}>{STATUS_LABEL[o.status as OrderStatus]}</span>
                  </div>
                  <ul className="my-3 flex-1 space-y-1.5 text-[15px]">
                    {o.items.map((i) => (
                      <li key={i.id}>
                        <b>{i.quantity}×</b> {i.name}{i.variant ? ` (${i.variant})` : ""}
                        {i.modifiers.length > 0 && <span className="text-sm text-muted-foreground"> · {i.modifiers.join(", ")}</span>}
                        {i.note && <span className="block text-sm italic text-cherry-700">“{i.note}”</span>}
                      </li>
                    ))}
                  </ul>
                  {o.note && <p className="mb-3 rounded-lg bg-gold-50 px-3 py-2 text-sm text-gold-600">Note: {o.note}</p>}
                  {o.cancelReason && <p className="mb-3 text-sm text-muted-foreground">Cancelled: {o.cancelReason}</p>}
                  <div className="flex items-center justify-between gap-2 border-t pt-3">
                    <span className="font-semibold">{formatINR(o.subtotalPaise)}</span>
                    <div className="flex flex-wrap justify-end gap-2">
                      {acts.map((a) => (
                        <Button key={a} size="sm" disabled={busyId === o.id} variant={a === "cancel" ? "outline" : "primary"}
                          onClick={() => (a === "cancel" ? setCancelling(o) : act(o, a))}>
                          {busyId === o.id && a !== "cancel" ? <Loader2 className="animate-spin" /> : a === "serve" ? <Check /> : a === "start" ? <ChefHat /> : null}{LABEL[a]}
                        </Button>
                      ))}
                    </div>
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      )}

      <CancelModal order={cancelling} onClose={() => setCancelling(null)} onConfirm={async (reason) => { if (cancelling && (await act(cancelling, "cancel", reason))) setCancelling(null); }} />
      {canOrder && <NewOrder open={adding} tables={tables} menu={menu} onClose={() => setAdding(false)} onDone={() => router.refresh()} />}
    </div>
  );
}

function CancelModal({ order, onClose, onConfirm }: { order: OrderView | null; onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <Modal open={!!order} onClose={onClose} title={`Cancel order #${order?.orderNo ?? ""}`}>
      <div className="space-y-3 p-5">
        <p className="text-sm text-muted-foreground">The kitchen stops working on it and any tracked stock goes back on the menu. The guest sees the reason.</p>
        <div className="flex flex-wrap gap-2">
          {["Guest changed their mind", "Item no longer available", "Entered by mistake"].map((s) => <button key={s} className="rounded-full border px-3 py-1 text-xs font-semibold hover:bg-cream-200" onClick={() => setReason(s)}>{s}</button>)}
        </div>
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Reason (optional)" />
        <div className="flex justify-end"><Button variant="destructive" onClick={() => { onConfirm(reason.trim()); setReason(""); }}>Cancel order</Button></div>
      </div>
    </Modal>
  );
}

function NewOrder({ open, tables, menu, onClose, onDone }: { open: boolean; tables: Props["tables"]; menu: PublicMenuCategory[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [tableId, setTableId] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [picking, setPicking] = useState<PublicMenuItem | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const quick = (item: PublicMenuItem) => needsChoices(item)
    ? setPicking(item)
    : setCart((c) => addLine(c, { key: lineKey(item.id, undefined, []), itemId: item.id, name: item.name, modifierIds: [], modifierNames: [], unitPaise: item.pricePaise, qty: 1 }));
  const inCart = Object.fromEntries(cart.reduce((m, l) => m.set(l.itemId, (m.get(l.itemId) ?? 0) + l.qty), new Map<string, number>()));

  const send = async () => {
    setBusy(true);
    try {
      await api("/api/v1/orders", { json: { tableId, note: note.trim() || undefined, items: cart.map((l) => ({ itemId: l.itemId, variantId: l.variantId, modifierIds: l.modifierIds, quantity: l.qty, note: l.note })) } });
      toast("ok", "Order sent to the kitchen");
      setCart([]); setNote(""); onDone(); onClose();
    } catch (e) { toast("err", (e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title="New order" wide>
      <div className="grid h-[75vh] min-h-0 gap-0 overflow-hidden md:grid-cols-[1fr_300px] max-md:grid-rows-[1fr_auto]">
        <div className="overflow-y-auto p-5"><MenuView menu={menu} onAdd={quick} inCart={inCart} compact /></div>
        <aside className="flex max-h-[40vh] min-h-0 flex-col gap-3 overflow-y-auto border-t bg-cream-50 p-5 md:max-h-none md:border-t-0 md:border-l">
          <Field label="Table"><Select value={tableId} onChange={(e) => setTableId(e.target.value)}><option value="">Choose a table…</option>{tables.map((t) => <option key={t.id} value={t.id}>{tName(t)}</option>)}</Select></Field>
          <ul className="flex-1 space-y-2 text-sm">
            {cart.length === 0 && <li className="py-6 text-center text-muted-foreground">Tap “Add” on a dish.</li>}
            {cart.map((l) => (
              <li key={l.key} className="flex items-start justify-between gap-2 rounded-lg border bg-card px-3 py-2">
                <span className="min-w-0"><b>{l.qty}×</b> {l.name}{l.variantName ? ` (${l.variantName})` : ""}{l.modifierNames.length ? <span className="block text-xs text-muted-foreground">{l.modifierNames.join(", ")}</span> : null}{l.note && <span className="block text-xs italic">“{l.note}”</span>}</span>
                <button aria-label={`Remove ${l.name}`} className="text-ink-400 hover:text-destructive" onClick={() => setCart((c) => c.filter((x) => x.key !== l.key))}><Trash2 className="size-4" /></button>
              </li>
            ))}
          </ul>
          <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Note for the kitchen" aria-label="Note for the kitchen" />
          <div className="flex justify-between font-bold"><span>{cartCount(cart)} item{cartCount(cart) === 1 ? "" : "s"}</span><span>{formatINR(cartTotal(cart))}</span></div>
          <Button size="lg" onClick={send} disabled={busy || !tableId || cart.length === 0}>{busy ? <Loader2 className="animate-spin" /> : <Check />} Send to kitchen</Button>
        </aside>
      </div>
      <ItemCustomizer item={picking} onClose={() => setPicking(null)} onAdd={(l) => setCart((c) => addLine(c, l))} />
    </Modal>
  );
}
