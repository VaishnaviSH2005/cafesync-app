"use client";

import { Clock4 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { inputCls, ToastProvider, useToast } from "@/components/ui/kit";
import { api } from "@/lib/api-client";
import { formatINR } from "@/lib/money";

export interface Shift { startedAt: string; openingCashPaise: number; cashPaise: number; totalPaise: number; payments: number }

export function ShiftCard({ shift }: { shift: Shift | null }) {
  return <ToastProvider><Inner shift={shift} /></ToastProvider>;
}

function Inner({ shift }: { shift: Shift | null }) {
  const router = useRouter();
  const toast = useToast();
  const [cash, setCash] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const paise = cash === "" ? undefined : Math.round(Number(cash) * 100);
    try {
      await api("/api/v1/shifts", { json: shift ? { action: "end", closingCashPaise: paise } : { action: "start", openingCashPaise: paise ?? 0 } });
      setCash(""); toast("ok", shift ? "Shift closed" : "Shift started"); router.refresh();
    } catch (err) { toast("err", (err as Error).message); }
  };

  return (
    <section className="flex flex-wrap items-center gap-4 rounded-xl border bg-card p-4 shadow-card" aria-label="My shift">
      <Clock4 className="size-6 text-cherry-600" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{shift ? `On shift since ${new Date(shift.startedAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}` : "Your shift hasn't started"}</p>
        <p className="text-sm text-muted-foreground">
          {shift ? `Collected ${formatINR(shift.totalPaise)} (${shift.payments} payments) · cash drawer should hold ${formatINR(shift.openingCashPaise + shift.cashPaise)}` : "Enter the cash in the drawer to begin."}
        </p>
      </div>
      <form onSubmit={submit} className="flex gap-2">
        <input value={cash} onChange={(e) => setCash(e.target.value)} type="number" min={0} step="0.01" inputMode="decimal" placeholder={shift ? "Counted cash ₹" : "Opening cash ₹"} aria-label={shift ? "Counted cash" : "Opening cash"} className={`${inputCls} w-40`} />
        <Button type="submit" variant={shift ? "outline" : "primary"} className="h-11">{shift ? "End shift" : "Start shift"}</Button>
      </form>
    </section>
  );
}
