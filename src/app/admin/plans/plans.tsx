"use client";

import { Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, inputCls, Modal, PageHeader, Switch, useToast } from "@/components/ui/kit";
import { UPI_ADDON } from "@/lib/addons";
import { api } from "@/lib/api-client";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";

interface Plan { id: string; code: string; name: string; pricePaise: number; intervalDays: number; trialDays: number; maxTables: number; maxStaff: number; maxMenuItems: number; isActive: boolean; sortOrder: number; subscribers: number }
interface Invoices { paidPaise: number; duePaise: number; invoices: { id: string; number: string; cafe: { id: string; name: string }; amountPaise: number; taxPaise: number; status: string; issuedAt: string }[] }

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export function Plans({ plans, invoices }: { plans: Plan[]; invoices: Invoices }) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState<Plan | "new" | null>(null);

  const act = async (id: string, action: "paid" | "void") => {
    if (action === "void" && !window.confirm("Cancel this invoice?")) return;
    try { await api(`/api/admin/invoices/${id}`, { method: "PATCH", json: { action } }); toast("ok", action === "paid" ? "Marked as paid" : "Invoice cancelled"); router.refresh(); }
    catch (e) { toast("err", (e as Error).message); }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div>
        <PageHeader title="Plans & billing" sub={`Collected ${formatINR(invoices.paidPaise)} · outstanding ${formatINR(invoices.duePaise)}`} actions={<Button onClick={() => setEditing("new")}><Plus /> New plan</Button>} />
        <div className="grid gap-4 md:grid-cols-3">
          {plans.map((p) => (
            <div key={p.id} className={cn("rounded-2xl border bg-card p-5 shadow-card", !p.isActive && "opacity-60")}>
              <div className="flex items-start justify-between">
                <div><p className="font-serif text-xl font-semibold">{p.name}</p><p className="text-xs font-bold tracking-wide text-muted-foreground">{p.code}{!p.isActive && " · HIDDEN"}</p></div>
                <Button variant="ghost" size="sm" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p)}><Pencil /></Button>
              </div>
              <p className="mt-2 text-3xl font-bold">{p.pricePaise ? formatINR(p.pricePaise) : "Free"}<span className="text-sm font-normal text-muted-foreground"> / {p.intervalDays} days</span></p>
              <p className="mt-2 text-sm">{p.maxTables} tables · {p.maxStaff} staff · {p.maxMenuItems} menu items</p>
              <p className="mt-1 text-sm text-muted-foreground">{p.subscribers} café{p.subscribers === 1 ? "" : "s"} on this plan</p>
              <p className="mt-1 text-sm text-muted-foreground">UPI payments: not included</p>
            </div>
          ))}
        </div>
        <div className="mt-4 rounded-2xl border-2 border-dashed border-cream-400 bg-card p-5">
          <p className="font-serif text-xl font-semibold">Add-on: {UPI_ADDON.name}</p>
          <p className="mt-1 text-3xl font-bold">{formatINR(UPI_ADDON.pricePaise)}<span className="text-sm font-normal text-muted-foreground"> / {UPI_ADDON.intervalDays} days + GST</span></p>
          <p className="mt-2 text-sm">{UPI_ADDON.summary}</p>
          <p className="mt-1 text-sm text-muted-foreground">{UPI_ADDON.note} Switch it on for a café from its page, under Add-on.</p>
        </div>
      </div>

      <div>
        <h2 className="mb-3 font-serif text-2xl font-semibold">Invoices</h2>
        <div className="overflow-x-auto rounded-2xl border bg-card shadow-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-b text-left text-xs tracking-wide text-ink-500 uppercase"><th className="p-3">Number</th><th className="p-3">Café</th><th className="p-3">Issued</th><th className="p-3 text-right">Total (incl. GST)</th><th className="p-3">Status</th><th className="p-3"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {invoices.invoices.map((i) => (
                <tr key={i.id} className="border-b last:border-0">
                  <td className="p-3 font-semibold">{i.number}</td>
                  <td className="p-3"><Link href={`/admin/cafes/${i.cafe.id}`} className="text-primary hover:underline">{i.cafe.name}</Link></td>
                  <td className="p-3">{day(i.issuedAt)}</td>
                  <td className="p-3 text-right tabular-nums">{formatINR(i.amountPaise + i.taxPaise)}</td>
                  <td className="p-3 font-bold">{i.status}</td>
                  <td className="p-3 text-right whitespace-nowrap">
                    {i.status === "DUE" && (<><Button size="sm" variant="outline" onClick={() => act(i.id, "paid")}>Mark paid</Button> <Button size="sm" variant="ghost" onClick={() => act(i.id, "void")}>Cancel</Button></>)}
                  </td>
                </tr>
              ))}
              {!invoices.invoices.length && <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">No invoices yet. Assign a paid plan from a café&apos;s page.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {editing && <PlanForm plan={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); toast("ok", "Plan saved"); router.refresh(); }} />}
    </div>
  );
}

function PlanForm({ plan, onClose, onSaved }: { plan: Plan | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [active, setActive] = useState(plan?.isActive ?? true);
  const num = (name: string, label: string, value: number, min = 0) => (
    <Field label={label}><input name={name} type="number" min={min} required defaultValue={value} className={inputCls} /></Field>
  );
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const n = (k: string) => Number(f[k]);
    try {
      await api(plan ? `/api/admin/plans/${plan.id}` : "/api/admin/plans", {
        method: plan ? "PUT" : "POST",
        json: { code: f.code.toUpperCase(), name: f.name, pricePaise: Math.round(n("price") * 100), intervalDays: n("intervalDays"), trialDays: n("trialDays"), maxTables: n("maxTables"), maxStaff: n("maxStaff"), maxMenuItems: n("maxMenuItems"), isActive: active, sortOrder: n("sortOrder") },
      });
      onSaved();
    } catch (err) { toast("err", (err as Error).message); }
  };
  return (
    <Modal open onClose={onClose} title={plan ? `Edit ${plan.name}` : "New plan"}>
      <form onSubmit={save} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name"><input name="name" required defaultValue={plan?.name} className={inputCls} /></Field>
          <Field label="Code"><input name="code" required defaultValue={plan?.code} readOnly={!!plan} className={cn(inputCls, plan && "bg-cream-200")} /></Field>
          <Field label="Price (₹)"><input name="price" type="number" min={0} step="0.01" required defaultValue={(plan?.pricePaise ?? 0) / 100} className={inputCls} /></Field>
          {num("intervalDays", "Billing period (days)", plan?.intervalDays ?? 30, 1)}
          {num("maxTables", "Max tables", plan?.maxTables ?? 10, 1)}
          {num("maxStaff", "Max staff", plan?.maxStaff ?? 5)}
          {num("maxMenuItems", "Max menu items", plan?.maxMenuItems ?? 100, 1)}
          {num("trialDays", "Trial days", plan?.trialDays ?? 0)}
          {num("sortOrder", "Display order", plan?.sortOrder ?? 0)}
          <label className="flex items-center gap-3 pt-6 text-sm font-semibold"><Switch checked={active} onChange={setActive} label="Plan is available" /> Available</label>
        </div>
        <Button type="submit" className="w-full">Save plan</Button>
      </form>
    </Modal>
  );
}
