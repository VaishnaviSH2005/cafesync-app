"use client";

import { Download, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, inputCls, Select, ToastProvider, useToast } from "@/components/ui/kit";
import { api } from "@/lib/api-client";

interface Props {
  cafeId: string;
  canDelete: boolean;
  data: {
    current: { plan: string; planId: string; expiresAt: string; state: string; daysLeft: number } | null;
    plans: { id: string; name: string; intervalDays: number }[];
  };
}

export function CafePlanPanel(props: Props) {
  return <ToastProvider><Panel {...props} /></ToastProvider>;
}

function Panel({ cafeId, canDelete, data }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [planId, setPlanId] = useState(data.current?.planId ?? data.plans[0]?.id ?? "");
  const [days, setDays] = useState(data.plans.find((p) => p.id === planId)?.intervalDays ?? 30);
  const { current } = data;

  const assign = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      const r = await api<{ invoice: string | null }>(`/api/admin/cafes/${cafeId}/subscription`, { json: { planId, days, graceDays: Number(f.get("graceDays")), invoice: f.get("invoice") === "on" } });
      toast("ok", r.invoice ? `Plan updated · invoice ${r.invoice}` : "Plan updated"); router.refresh();
    } catch (err) { toast("err", (err as Error).message); }
  };

  return (
    <section className="grid gap-6 rounded-xl border bg-card p-6 shadow-card lg:grid-cols-[1.3fr_1fr]">
      <div>
        <h2 className="font-serif text-xl font-semibold">Subscription</h2>
        <p className="mt-1 mb-4 text-sm">
          {current ? <><b>{current.plan}</b> · {current.state} · {current.state === "expired" ? "ended" : "until"} {new Date(current.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}</> : "No plan assigned."}
        </p>
        <form onSubmit={assign} className="grid items-end gap-3 sm:grid-cols-3">
          <Field label="Plan"><Select value={planId} onChange={(e) => { setPlanId(e.target.value); setDays(data.plans.find((p) => p.id === e.target.value)!.intervalDays); }}>{data.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <Field label="For (days)"><input type="number" min={1} max={1095} value={days} onChange={(e) => setDays(Number(e.target.value))} className={inputCls} /></Field>
          <Field label="Grace days"><input name="graceDays" type="number" min={0} max={90} defaultValue={3} className={inputCls} /></Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input name="invoice" type="checkbox" defaultChecked className="size-4 accent-cherry-600" /> Raise an invoice (paid plans only)</label>
          <Button type="submit">{current ? "Change / renew" : "Assign plan"}</Button>
        </form>
      </div>

      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <a href={`/api/admin/cafes/${cafeId}/export`} className={buttonVariants({ variant: "outline", size: "sm" })}><Download /> Export data</a>
          <Button variant="ghost" size="sm" disabled={!canDelete} title={canDelete ? undefined : "Suspend the café first"} onClick={async () => {
            if (!window.confirm("Delete this café? Staff lose access and guests' personal details are erased. This cannot be undone.")) return;
            try { await api(`/api/admin/cafes/${cafeId}/delete`, { method: "POST" }); router.push("/admin/cafes"); router.refresh(); } catch (e) { toast("err", (e as Error).message); }
          }}><Trash2 /> Delete café</Button>
        </div>
      </div>
    </section>
  );
}
