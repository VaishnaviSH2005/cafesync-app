"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Switch, ToastProvider, useToast } from "@/components/ui/kit";
import { UPI_ADDON } from "@/lib/addons";
import { api } from "@/lib/api-client";
import { CAFE_MODULES } from "@/lib/modules";
import { formatINR } from "@/lib/money";

const GROUPS = [
  { title: "What guests can do", keys: ["ordering", "reservations", "onlinePayments", "upiPayments", "guestPhone"] },
  { title: "Screens the café's team can open", keys: ["reports", "customers"] },
] as const;

/** The platform admin's switches for one café: what it is allowed to use. */
export function CafePermissions(props: { cafeId: string; flags: Record<string, boolean> }) {
  return <ToastProvider><Inner {...props} /></ToastProvider>;
}

function Inner({ cafeId, flags }: { cafeId: string; flags: Record<string, boolean> }) {
  const router = useRouter();
  const toast = useToast();
  const [invoice, setInvoice] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const set = async (key: string, on: boolean) => {
    setBusy(key);
    try {
      const r = await api<{ invoice: string | null }>(`/api/admin/cafes/${cafeId}/features`, { method: "PUT", json: { [key]: on, ...(key === "upiPayments" && on ? { invoice } : {}) } });
      toast("ok", r.invoice ? `UPI payments on · invoice ${r.invoice}` : "Saved");
      router.refresh();
    } catch (e) { toast("err", (e as Error).message); }
    finally { setBusy(null); }
  };

  return (
    <section className="rounded-xl border bg-card p-6 shadow-card">
      <h2 className="font-serif text-xl font-semibold">Permissions</h2>
      <p className="mt-1 text-sm text-muted-foreground">Choose what this café is allowed to use. A switch that is off takes effect at once, for everyone in the café.</p>
      <div className="mt-5 grid gap-8 lg:grid-cols-2">
        {GROUPS.map((g) => (
          <div key={g.title}>
            <h3 className="mb-2 text-xs font-bold tracking-wide text-ink-500 uppercase">{g.title}</h3>
            <ul className="divide-y">
              {g.keys.map((key) => {
                const m = CAFE_MODULES.find((x) => x.key === key)!;
                return (
                  <li key={key} className="py-3">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">{m.label}{key === "upiPayments" && <span className="ml-2 rounded-full bg-gold-50 px-2 py-0.5 text-[11px] font-bold text-gold-600">Add-on {formatINR(UPI_ADDON.pricePaise)}</span>}</p>
                        <p className="text-[13px] text-muted-foreground">{m.hint}</p>
                      </div>
                      <Switch checked={!!flags[key]} label={m.label} disabled={busy === key} onChange={(v) => set(key, v)} />
                    </div>
                    {key === "upiPayments" && !flags[key] && (
                      <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={invoice} onChange={(e) => setInvoice(e.target.checked)} className="size-4 accent-cherry-600" /> Raise the {formatINR(UPI_ADDON.pricePaise)} + GST invoice when turning on</label>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
