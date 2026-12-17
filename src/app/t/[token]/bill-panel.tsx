"use client";

import { Check, CreditCard, Loader2, QrCode, Smartphone, Star } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useT } from "@/components/guest";
import { Button, buttonVariants } from "@/components/ui/button";
import { inputCls } from "@/components/ui/kit";
import { api } from "@/lib/api-client";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";

interface Bill {
  subtotalPaise: number; discountPaise: number; serviceChargePaise: number; cgstPaise: number; sgstPaise: number; roundOffPaise: number; tipPaise: number;
  totalPaise: number; paidPaise: number; duePaise: number; gstInclusive: boolean; upi: string | null; upiId: string | null; scanner: string | null; ownScanner: boolean; online: boolean;
}

declare global {
  interface Window { Razorpay?: new (options: Record<string, unknown>) => { open: () => void } }
}

function loadCheckout() {
  return new Promise<void>((resolve, reject) => {
    if (window.Razorpay) return resolve();
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve();
    s.onerror = () => { s.remove(); reject(new Error("Couldn't load the payment window. Check your connection.")); };
    document.body.appendChild(s);
  });
}

/** The running bill with taxes, and the ways to pay it. `version` changes whenever the visit does. */
export function BillPanel({ token, version, onPaid, claimed, onClaim }: { token: string; version: string; onPaid: () => void; claimed: boolean; onClaim: () => void }) {
  const t = useT();
  const [bill, setBill] = useState<Bill | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const fetchBill = useCallback(() => api<{ bill: Bill | null }>(`/api/public/tables/${token}/bill`), [token]);
  useEffect(() => {
    let live = true;
    fetchBill().then((r) => live && setBill(r.bill)).catch(() => { /* offline: keep what we show */ });
    return () => { live = false; };
  }, [fetchBill, version]);

  const payOnline = async () => {
    setBusy(true); setErr("");
    try {
      await loadCheckout();
      const o = await api<{ key: string; orderId: string; amountPaise: number; name: string; billNo: number }>(`/api/public/tables/${token}/pay`, { method: "POST" });
      new window.Razorpay!({
        key: o.key, order_id: o.orderId, amount: o.amountPaise, currency: "INR", name: o.name, description: `Bill ${o.billNo}`,
        handler: async (response: Record<string, string>) => {
          try { await api(`/api/public/tables/${token}/pay/verify`, { json: response }); onPaid(); }
          catch (e) { setErr((e as Error).message); }
        },
      }).open();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  if (!bill) return null;
  const rows: [string, number][] = [
    [t("Subtotal"), bill.subtotalPaise],
    [t("Discount"), -bill.discountPaise],
    [t("Service charge"), bill.serviceChargePaise],
    ...(bill.gstInclusive ? [] : ([["CGST", bill.cgstPaise], ["SGST", bill.sgstPaise]] as [string, number][])),
    [t("Round off"), bill.roundOffPaise],
    [t("Paid"), -bill.paidPaise],
  ];

  return (
    <section aria-label={t("Your bill")} className="rounded-2xl border bg-card p-5 shadow-card">
      <h2 className="font-serif text-2xl font-semibold">{t("Your bill")}</h2>
      <dl className="mt-3 space-y-1 text-sm">
        {rows.filter(([label, v], i) => i === 0 || (v !== 0 && label)).map(([label, v]) => (
          <div key={label} className="flex justify-between"><dt className="text-muted-foreground">{label}</dt><dd className="tabular-nums">{v < 0 ? `−${formatINR(-v)}` : formatINR(v)}</dd></div>
        ))}
        <div className="flex justify-between border-t pt-2 text-lg font-bold"><dt>{t("To pay")}</dt><dd className="tabular-nums">{formatINR(bill.duePaise)}</dd></div>
      </dl>
      {bill.gstInclusive && <p className="mt-1 text-xs text-muted-foreground">{t("Prices include GST")} (CGST {formatINR(bill.cgstPaise)} + SGST {formatINR(bill.sgstPaise)})</p>}
      {bill.serviceChargePaise > 0 && <p className="mt-1 text-xs text-muted-foreground">{t("The service charge is voluntary — ask us to remove it if you wish.")}</p>}

      {bill.duePaise > 0 && (
        <div className="mt-4 space-y-2">
          {bill.online && <Button size="lg" className="w-full" onClick={payOnline} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <CreditCard />} {t("Pay online")} · {formatINR(bill.duePaise)}</Button>}
          {(bill.upi || bill.scanner) && (
            <>
              {bill.upi && <a href={bill.upi} className={cn(buttonVariants({ variant: bill.online ? "outline" : "primary", size: "lg" }), "w-full")}><Smartphone /> {t("Pay with a UPI app")} · {formatINR(bill.duePaise)}</a>}
              {bill.scanner && (
                <details className="rounded-xl border px-4 py-3" open={!bill.upi}>
                  <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold"><QrCode className="size-4" /> {t("Show the café's scanner")}</summary>
                  <div className="mt-3 space-y-2 text-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={bill.scanner} alt={t("Payment scanner")} className="mx-auto w-full max-w-64 rounded-lg bg-white p-2" />
                    {bill.ownScanner && <p className="text-sm font-semibold">{t("Enter {amount} when you pay.", { amount: formatINR(bill.duePaise) })}</p>}
                    {bill.upiId && <p className="text-sm text-muted-foreground">UPI ID: <span className="font-semibold text-foreground select-all">{bill.upiId}</span></p>}
                  </div>
                </details>
              )}
              <Button variant="secondary" size="lg" className="w-full" onClick={onClaim} disabled={claimed}><Check /> {t(claimed ? "Staff told — waiting for them to confirm" : "I've paid by UPI")}</Button>
            </>
          )}
          <p className="text-center text-sm font-semibold text-muted-foreground">{t("Or pay at the counter.")}</p>
        </div>
      )}
      {err && <p role="alert" className="mt-3 rounded-lg bg-cherry-50 px-4 py-2.5 text-sm font-medium text-cherry-800">{err}</p>}
    </section>
  );
}

export interface Settled { visitId: string; receipt: string; rated: boolean; canRate: boolean }

export function SettledCard({ token, visit, onNewOrder }: { token: string; visit: Settled; onNewOrder: () => void }) {
  const t = useT();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [sent, setSent] = useState(visit.rated);
  const [err, setErr] = useState("");

  const rate = async () => {
    setErr("");
    try { await api(`/api/public/tables/${token}/feedback`, { json: { visitId: visit.visitId, rating, comment } }); setSent(true); }
    catch (e) { setErr((e as Error).message); }
  };

  return (
    <section className="space-y-4 rounded-2xl border bg-card p-6 text-center shadow-card">
      <p className="font-serif text-2xl font-semibold">{t("Your bill is settled. Thank you!")}</p>
      <div className="flex flex-wrap justify-center gap-3">
        <a href={visit.receipt} target="_blank" rel="noopener" className={buttonVariants({ variant: "outline" })}>{t("View receipt")}</a>
        <Button variant="secondary" onClick={onNewOrder}>{t("Start a new order")}</Button>
      </div>
      {visit.canRate && (
        <div className="border-t pt-4">
          {sent ? <p className="font-semibold text-success">{t("Thanks for your feedback!")}</p> : (
            <>
              <p className="font-semibold">{t("How was your visit?")}</p>
              <div className="mt-2 flex justify-center gap-1" role="radiogroup" aria-label={t("How was your visit?")}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} role="radio" aria-checked={rating === n} aria-label={t("{n} stars", { n })} onClick={() => setRating(n)} className="p-1">
                    <Star className={cn("size-9", n <= rating ? "fill-amber-500 text-amber-500" : "text-cream-400")} />
                  </button>
                ))}
              </div>
              {rating > 0 && (
                <div className="mt-3 space-y-2">
                  <input className={inputCls} value={comment} maxLength={500} onChange={(e) => setComment(e.target.value)} placeholder={t("Tell us more (optional)")} aria-label={t("Tell us more (optional)")} />
                  <Button className="w-full" onClick={rate}>{t("Send rating")}</Button>
                </div>
              )}
              {err && <p role="alert" className="mt-2 text-sm text-destructive">{err}</p>}
            </>
          )}
        </div>
      )}
    </section>
  );
}
