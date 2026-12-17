"use client";

import { ArrowLeft, ArrowRightLeft, Banknote, CheckCircle2, CreditCard, Loader2, Merge, Printer, QrCode, Share2, Split, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, inputCls, Modal, PageHeader, Segmented, Select, Switch, ToastProvider, useToast } from "@/components/ui/kit";
import { api } from "@/lib/api-client";
import { computeBill } from "@/lib/billing";
import { formatINR } from "@/lib/money";
import { newKey } from "@/lib/new-key";
import { cn } from "@/lib/utils";

interface Screen {
  session: { id: string; status: string; table: { id: string; name: string } };
  items: { id: string; orderId: string; orderNo: number; name: string; detail: string; qty: number; lineTotalPaise: number }[];
  pendingOrders: number;
  totals: ReturnType<typeof computeBill>;
  options: { discountType: "NONE" | "PERCENT" | "FLAT"; discountValue: number; couponCode: string; serviceChargeWaived: boolean; tipPaise: number; customerName: string; customerPhone: string };
  serviceChargeBps: number;
  upiId: string;
  bill: { id: string; billNo: number; status: string; totalPaise: number; paidPaise: number; receipt: string; payments: { id: string; mode: string; amountPaise: number }[] } | null;
}
interface Props { screen: Screen; qr: string | null; scanner: string | null; freeTables: { id: string; name: string }[]; others: { id: string; name: string }[]; can: { discount: boolean; cancel: boolean; manage: boolean } }

export function BillScreen(props: Props) {
  return <ToastProvider><Inner {...props} /></ToastProvider>;
}

const rupees = (p: number) => (p ? String(p / 100) : "");
const toPaise = (s: string) => Math.max(0, Math.round((Number(s) || 0) * 100));

function Inner({ screen, qr, scanner, freeTables, others, can }: Props) {
  const { session, items, totals, options, bill } = screen;
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [discountType, setDiscountType] = useState(options.couponCode ? "NONE" : options.discountType);
  const [discount, setDiscount] = useState(options.couponCode ? "" : options.discountType === "NONE" ? "" : String(options.discountValue / 100));
  const [coupon, setCoupon] = useState(options.couponCode);
  const [tip, setTip] = useState(rupees(options.tipPaise));
  const [waived, setWaived] = useState(options.serviceChargeWaived);
  const [name, setName] = useState(options.customerName);
  const [phone, setPhone] = useState(options.customerPhone.replace(/^\+91/, ""));
  const [mode, setMode] = useState<"CASH" | "UPI" | "CARD">("CASH");
  const [amount, setAmount] = useState("");
  const [tendered, setTendered] = useState("");
  const [splitting, setSplitting] = useState(false);
  const [moving, setMoving] = useState<"move" | "merge" | null>(null);
  const payKey = useRef("");

  const paid = bill?.status === "PAID" || session.status === "CLOSED";
  const due = bill ? Math.max(0, bill.totalPaise - bill.paidPaise) : 0;
  useEffect(() => { payKey.current = newKey("pay"); }, [bill?.paidPaise, bill?.totalPaise]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); if (ok) toast("ok", ok); router.refresh(); return true; }
    catch (e) { toast("err", (e as Error).message); return false; }
    finally { setBusy(false); }
  };

  const save = () => run(() => api(`/api/v1/billing/sessions/${session.id}`, {
    method: "PUT",
    json: {
      ...(can.discount && !coupon.trim() ? { discountType, discountValue: discountType === "NONE" ? 0 : Math.round((Number(discount) || 0) * 100) } : {}),
      couponCode: coupon.trim(), tipPaise: toPaise(tip), serviceChargeWaived: waived,
      customerName: name.trim(), customerPhone: phone.trim(),
    },
  }), bill ? "Bill updated" : "Bill raised");

  const pay = () => run(async () => {
    const value = amount ? toPaise(amount) : due;
    await api(`/api/v1/billing/bills/${bill!.id}/payments`, { json: { mode, amountPaise: value, idempotencyKey: payKey.current } });
    setAmount(""); setTendered("");
  }, "Payment recorded");

  const removeItem = (i: Screen["items"][number]) => {
    const reason = "Removed at the counter";
    run(() => api(`/api/v1/orders/${i.orderId}/items/${i.id}`, { method: "DELETE", json: { reason } }), `${i.name} removed`);
  };

  const print = () => run(async () => {
    const r = await api<{ queued: boolean; receipt: string }>(`/api/v1/billing/bills/${bill!.id}/print`, { method: "POST" });
    if (r.queued) toast("ok", "Sent to the printer");
    else window.open(r.receipt, "_blank");
  });

  const share = () => {
    const text = `Your bill #${bill!.billNo}: ${formatINR(bill!.totalPaise)}\n${location.origin}${bill!.receipt}`;
    const to = phone.trim().length === 10 ? `91${phone.trim()}` : "";
    window.open(`https://wa.me/${to}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  };

  const change = mode === "CASH" && tendered ? toPaise(tendered) - (amount ? toPaise(amount) : due) : 0;

  return (
    <div>
      <Link href="/dashboard/billing" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-primary"><ArrowLeft className="size-4" /> All tables</Link>
      <PageHeader title={session.table.name} sub={bill ? `Bill #${bill.billNo}` : "Running order"}
        actions={!paid && (
          <>
            {can.manage && <Button variant="outline" size="sm" onClick={() => setMoving("move")}><ArrowRightLeft /> Move table</Button>}
            {can.manage && others.length > 0 && <Button variant="outline" size="sm" onClick={() => setMoving("merge")}><Merge /> Merge</Button>}
            {items.length > 0 && <Button variant="outline" size="sm" onClick={() => setSplitting(true)}><Split /> Split</Button>}
            {bill && bill.paidPaise === 0 && <Button variant="outline" size="sm" onClick={() => run(() => api(`/api/v1/billing/sessions/${session.id}/reopen`, { method: "POST" }), "Table can order again")}><Undo2 /> Reopen</Button>}
          </>
        )} />

      {screen.pendingOrders > 0 && <p className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">{screen.pendingOrders} order is waiting for confirmation. <Link href="/dashboard/orders" className="underline">Accept or cancel it</Link> before billing.</p>}

      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <section className="rounded-2xl border bg-card shadow-card">
            {items.length === 0 ? (
              <div className="p-6 text-center">
                <p className="text-muted-foreground">Nothing to charge on this table.</p>
                {!paid && <Button className="mt-3" variant="outline" onClick={async () => { if (await run(() => api(`/api/v1/billing/sessions/${session.id}`, { method: "DELETE" }), "Table is free")) router.push("/dashboard/billing"); }}>Free the table</Button>}
              </div>
            ) : (
              <ul className="divide-y">
                {items.map((i) => (
                  <li key={i.id} className="flex items-center gap-3 px-5 py-3">
                    <span className="w-8 font-bold">{i.qty}×</span>
                    <span className="min-w-0 flex-1">{i.name}<span className="block text-xs text-muted-foreground">#{i.orderNo}{i.detail ? ` · ${i.detail}` : ""}</span></span>
                    <span className="font-semibold">{formatINR(i.lineTotalPaise)}</span>
                    {!paid && can.cancel && <button aria-label={`Remove ${i.name}`} disabled={busy} className="rounded-lg p-2 text-ink-400 hover:bg-cherry-50 hover:text-destructive" onClick={() => removeItem(i)}><Trash2 className="size-4" /></button>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {!paid && items.length > 0 && (
            <section className="rounded-2xl border bg-card p-5 shadow-card">
              <h2 className="mb-3 font-serif text-xl font-semibold">Discounts & guest</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {can.discount && (
                  <Field label="Discount">
                    <div className="flex gap-2">
                      <Segmented value={discountType} onChange={(v) => { setDiscountType(v); if (v !== "NONE") setCoupon(""); }} options={[{ value: "NONE", label: "None" }, { value: "PERCENT", label: "%" }, { value: "FLAT", label: "₹" }]} />
                      <input className={inputCls} inputMode="decimal" disabled={discountType === "NONE"} value={discount} onChange={(e) => setDiscount(e.target.value)} aria-label="Discount amount" />
                    </div>
                  </Field>
                )}
                <Field label="Coupon code"><input className={cn(inputCls, "uppercase")} value={coupon} onChange={(e) => { setCoupon(e.target.value); if (e.target.value) { setDiscountType("NONE"); setDiscount(""); } }} maxLength={24} /></Field>
                <Field label="Tip (₹)"><input className={inputCls} inputMode="decimal" value={tip} onChange={(e) => setTip(e.target.value)} /></Field>
                <Field label="Guest name"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></Field>
                <Field label="Guest mobile" hint="Saves visit history and loyalty points"><input className={inputCls} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={10} /></Field>
                {screen.serviceChargeBps > 0 && (
                  <div className="flex items-center justify-between gap-3 self-end rounded-lg border px-3 py-2.5">
                    <span className="text-sm font-semibold">Service charge {screen.serviceChargeBps / 100}%<span className="block text-xs font-normal text-muted-foreground">Optional — remove if the guest asks</span></span>
                    <Switch label="Charge service charge" checked={!waived} onChange={(v) => setWaived(!v)} />
                  </div>
                )}
              </div>
              <Button className="mt-4" size="lg" disabled={busy || screen.pendingOrders > 0} onClick={save}>{busy ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} {bill ? "Update bill" : "Raise bill"}</Button>
            </section>
          )}
        </div>

        <div className="space-y-5">
          <section className="rounded-2xl border bg-card p-5 shadow-card">
            <dl className="space-y-1.5 text-sm">
              <Line label="Subtotal" value={totals.subtotalPaise} />
              {totals.discountPaise > 0 && <Line label="Discount" value={-totals.discountPaise} />}
              {totals.serviceChargePaise > 0 && <Line label="Service charge" value={totals.serviceChargePaise} />}
              <Line label="CGST" value={totals.cgstPaise} />
              <Line label="SGST" value={totals.sgstPaise} />
              {totals.roundOffPaise !== 0 && <Line label="Round off" value={totals.roundOffPaise} />}
              {totals.tipPaise > 0 && <Line label="Tip" value={totals.tipPaise} />}
              <div className="flex justify-between border-t pt-2 text-2xl font-bold"><dt>Total</dt><dd className="text-cherry-700">{formatINR(bill?.totalPaise ?? totals.totalPaise)}</dd></div>
              {bill?.payments.map((p) => <Line key={p.id} label={`Received · ${p.mode}`} value={p.amountPaise} />)}
            </dl>
            {bill && (
              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={print}><Printer /> Print</Button>
                <a className={buttonVariants({ variant: "outline", size: "sm" })} href={`${bill.receipt}?paper=a4`} target="_blank">A4 / PDF</a>
                <Button variant="outline" size="sm" onClick={share}><Share2 /> WhatsApp</Button>
              </div>
            )}
          </section>

          {paid ? (
            <p className="flex items-center justify-center gap-2 rounded-2xl border border-green-300 bg-green-50 p-5 font-semibold text-green-800"><CheckCircle2 /> Paid. The table is free.</p>
          ) : bill ? (
            <section className="rounded-2xl border-2 border-cherry-200 bg-card p-5 shadow-card">
              <p className="mb-3 flex justify-between text-lg font-bold"><span>Due</span><span>{formatINR(due)}</span></p>
              <div className="mb-3 grid grid-cols-3 gap-2">
                {([["CASH", Banknote], ["UPI", QrCode], ["CARD", CreditCard]] as const).map(([m, Icon]) => (
                  <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)} className={cn("flex h-16 flex-col items-center justify-center gap-1 rounded-xl border-2 text-sm font-bold", mode === m ? "border-cherry-600 bg-cherry-50 text-cherry-800" : "border-cream-300")}><Icon className="size-5" />{m}</button>
                ))}
              </div>
              {mode === "UPI" && (qr
                ? <div className="mx-auto mb-3 w-44 rounded-xl border bg-white p-2" dangerouslySetInnerHTML={{ __html: qr }} />
                : scanner
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={scanner} alt="Payment scanner" className="mx-auto mb-3 w-44 rounded-xl border bg-white p-2" />
                  : <p className="mb-3 text-sm text-muted-foreground">Add your UPI ID or scanner under Settings to show a payment QR here.</p>)}
              <div className="grid grid-cols-2 gap-2">
                <Field label="Amount (₹)" hint="Leave blank for the full due"><input className={inputCls} inputMode="decimal" value={amount} placeholder={rupees(due)} onChange={(e) => setAmount(e.target.value)} /></Field>
                {mode === "CASH" && <Field label="Cash given (₹)" hint={change > 0 ? `Return ${formatINR(change)}` : undefined}><input className={inputCls} inputMode="decimal" value={tendered} onChange={(e) => setTendered(e.target.value)} /></Field>}
              </div>
              <Button size="lg" className="mt-3 w-full" disabled={busy} onClick={pay}>{busy ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} {due === 0 ? "Close bill" : `Received ${formatINR(amount ? toPaise(amount) : due)}`}</Button>
            </section>
          ) : (
            <p className="rounded-2xl border border-dashed p-5 text-center text-sm text-muted-foreground">Raise the bill to take payment. New orders from this table pause until it is paid or reopened.</p>
          )}
        </div>
      </div>

      <SplitModal open={splitting} onClose={() => setSplitting(false)} items={items} total={bill?.totalPaise ?? totals.totalPaise}
        canUse={!!bill && !paid} onUse={(p) => { setAmount(String(Math.min(p, due) / 100)); setSplitting(false); }} />

      <Modal open={!!moving} onClose={() => setMoving(null)} title={moving === "merge" ? "Merge into another table" : "Move to a free table"}>
        <Field label={moving === "merge" ? "These orders join the bill of" : "New table"}>
          <Select defaultValue="" onChange={async (e) => {
            const v = e.target.value;
            if (!v) return;
            const ok = await run(() => api(`/api/v1/billing/sessions/${session.id}/${moving}`, { json: moving === "merge" ? { intoSessionId: v } : { tableId: v } }), moving === "merge" ? "Tables merged" : "Table moved");
            setMoving(null);
            if (ok && moving === "merge") router.push(`/dashboard/billing/${v}`);
          }}>
            <option value="">Choose…</option>
            {(moving === "merge" ? others : freeTables).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </Field>
      </Modal>
    </div>
  );
}

const Line = ({ label, value }: { label: string; value: number }) => (
  <div className="flex justify-between"><dt className="text-muted-foreground">{label}</dt><dd>{formatINR(value)}</dd></div>
);

/** Work out each person's share — equally, or by what they ate — then record it as a payment. */
function SplitModal({ open, onClose, items, total, canUse, onUse }: { open: boolean; onClose: () => void; items: Screen["items"]; total: number; canUse: boolean; onUse: (paise: number) => void }) {
  const [how, setHow] = useState<"equal" | "items">("equal");
  const [people, setPeople] = useState(2);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const subtotal = items.reduce((s, i) => s + i.lineTotalPaise, 0);
  const chosen = items.filter((i) => picked.has(i.id)).reduce((s, i) => s + i.lineTotalPaise, 0);
  // Taxes, discounts and charges are shared in proportion to what each person had.
  const share = how === "equal" ? Math.ceil(total / people / 100) * 100 : subtotal ? Math.round((total * chosen) / subtotal / 100) * 100 : 0;

  return (
    <Modal open={open} onClose={onClose} title="Split the bill">
      <div className="space-y-4">
        <Segmented value={how} onChange={setHow} options={[{ value: "equal", label: "Equally" }, { value: "items", label: "By items" }]} />
        {how === "equal" ? (
          <Field label="Number of people"><input className={inputCls} type="number" min={2} max={20} value={people} onChange={(e) => setPeople(Math.min(20, Math.max(2, Number(e.target.value) || 2)))} /></Field>
        ) : (
          <ul className="max-h-64 divide-y overflow-y-auto">
            {items.map((i) => (
              <li key={i.id}>
                <label className="flex items-center gap-3 py-2 text-sm">
                  <input type="checkbox" className="size-4 accent-cherry-600" checked={picked.has(i.id)} onChange={() => setPicked((s) => { const n = new Set(s); if (!n.delete(i.id)) n.add(i.id); return n; })} />
                  <span className="flex-1">{i.qty}× {i.name}</span><span>{formatINR(i.lineTotalPaise)}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <p className="flex justify-between text-lg font-bold"><span>{how === "equal" ? "Each pays" : "This person pays"}</span><span>{formatINR(share)}</span></p>
        {canUse ? <Button className="w-full" disabled={!share} onClick={() => onUse(share)}>Use as payment amount</Button>
          : <p className="text-sm text-muted-foreground">Raise the bill first to record separate payments.</p>}
      </div>
    </Modal>
  );
}
