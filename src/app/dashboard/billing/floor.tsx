"use client";

import { motion } from "framer-motion";
import { Ban, BellRing, Clock, Printer, Receipt } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useLiveOrders } from "@/app/dashboard/orders/orders-board";
import { Button } from "@/components/ui/button";
import { Empty, Modal, PageHeader, Textarea, ToastProvider, useToast } from "@/components/ui/kit";
import { api } from "@/lib/api-client";
import { formatINR } from "@/lib/money";
import { minutesSince } from "@/lib/order-rules";
import { cn } from "@/lib/utils";

interface Open { id: string; table: { id: string; name: string }; openedAt: string; status: string; items: number; runningPaise: number; waiting: number; wantsBill: boolean; saysPaid: boolean; bill: { billNo: number; totalPaise: number; paidPaise: number } | null }
interface Paid { id: string; billNo: number; status: string; totalPaise: number; table: string; modes: string[]; at: string; customerName: string | null }
interface Props { open: Open[]; bills: Paid[]; canVoid: boolean }

export function BillingFloor(props: Props) {
  return <ToastProvider><Inner {...props} /></ToastProvider>;
}

function Inner({ open, bills, canVoid }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [voiding, setVoiding] = useState<Paid | null>(null);
  const [reason, setReason] = useState("");
  useLiveOrders();

  const taken = bills.filter((b) => b.status === "PAID").reduce((s, b) => s + b.totalPaise, 0);
  const print = async (b: Paid) => {
    try {
      const r = await api<{ queued: boolean; receipt: string }>(`/api/v1/billing/bills/${b.id}/print`, { method: "POST" });
      if (r.queued) toast("ok", "Sent to the printer");
      else window.open(`${r.receipt}?paper=80`, "_blank");
    } catch (e) { toast("err", (e as Error).message); }
  };
  const doVoid = async () => {
    try {
      await api(`/api/v1/billing/bills/${voiding!.id}/void`, { json: { reason } });
      toast("ok", `Bill #${voiding!.billNo} voided`); setVoiding(null); setReason(""); router.refresh();
    } catch (e) { toast("err", (e as Error).message); }
  };

  return (
    <div>
      <PageHeader title="Billing" sub={`${open.length} table${open.length === 1 ? "" : "s"} running · ${formatINR(taken)} collected today`} />

      {open.length === 0 ? (
        <Empty icon={<Receipt className="size-6" />} title="No tables to bill" sub="A table appears here as soon as it has an order." />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {open.map((s) => (
            <motion.li key={s.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
              <Link href={`/dashboard/billing/${s.id}`} className={cn("block rounded-2xl border bg-card p-5 shadow-card transition-transform hover:-translate-y-0.5", (s.wantsBill || s.saysPaid) && "border-amber-400 bg-amber-50")}>
                <div className="flex items-start justify-between gap-2">
                  <p className="font-serif text-2xl font-semibold">{s.table.name}</p>
                  {s.bill ? <span className="rounded-full bg-cherry-600 px-2.5 py-1 text-xs font-bold text-white">Bill #{s.bill.billNo}</span>
                    : s.wantsBill ? <span className="inline-flex items-center gap-1 rounded-full bg-amber-200 px-2.5 py-1 text-xs font-bold text-amber-900"><BellRing className="size-3" /> Wants bill</span> : null}
                </div>
                {s.saysPaid && <p className="mt-1 text-sm font-semibold text-amber-800">Says they paid by UPI — check your app</p>}
                <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground"><Clock className="size-3.5" /> {minutesSince(s.openedAt)} min · {s.items} item{s.items === 1 ? "" : "s"}</p>
                {s.waiting > 0 && <p className="mt-1 text-sm font-semibold text-amber-800">{s.waiting} order waiting for confirmation</p>}
                <p className="mt-3 text-2xl font-bold text-cherry-700">{formatINR(s.bill?.totalPaise ?? s.runningPaise)}</p>
                {s.bill && s.bill.paidPaise > 0 && <p className="text-sm text-muted-foreground">{formatINR(s.bill.paidPaise)} received</p>}
              </Link>
            </motion.li>
          ))}
        </ul>
      )}

      <h2 className="mt-10 mb-3 font-serif text-2xl font-semibold">Today&apos;s bills</h2>
      {bills.length === 0 ? <p className="rounded-xl border border-dashed py-8 text-center text-muted-foreground">Settled bills show up here for reprinting.</p> : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-cream-200 text-left text-xs tracking-wide text-ink-500 uppercase"><tr><th className="px-4 py-2.5">Bill</th><th className="px-4">Table</th><th className="px-4">Paid by</th><th className="px-4 text-right">Total</th><th className="px-4 text-right">Actions</th></tr></thead>
            <tbody>
              {bills.map((b) => (
                <tr key={b.id} className={cn("border-t", b.status === "VOID" && "text-muted-foreground line-through")}>
                  <td className="px-4 py-2.5 font-semibold">#{b.billNo}<span className="block text-xs font-normal text-muted-foreground">{new Date(b.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</span></td>
                  <td className="px-4">{b.table}{b.customerName ? ` · ${b.customerName}` : ""}</td>
                  <td className="px-4">{b.modes.join(" + ") || "—"}</td>
                  <td className="px-4 text-right font-semibold">{formatINR(b.totalPaise)}</td>
                  <td className="px-4 py-1.5 text-right whitespace-nowrap">
                    <Button size="sm" variant="ghost" onClick={() => print(b)}><Printer /> Print</Button>
                    {canVoid && b.status === "PAID" && <Button size="sm" variant="ghost" onClick={() => setVoiding(b)}><Ban /> Void</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={!!voiding} onClose={() => setVoiding(null)} title={`Void bill #${voiding?.billNo ?? ""}`}>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">The bill is removed from sales and its payments are marked refunded. Return the money to the guest yourself. This is recorded in the activity log.</p>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Why is it being voided?" aria-label="Reason" />
          <div className="flex justify-end"><Button variant="destructive" disabled={reason.trim().length < 3} onClick={doVoid}>Void bill</Button></div>
        </div>
      </Modal>
    </div>
  );
}
