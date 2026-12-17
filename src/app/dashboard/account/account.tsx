"use client";

import { LifeBuoy, Plus } from "lucide-react";
import { signOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { STATUS_STYLE, TicketThread, type Message } from "@/components/ticket-thread";
import { Button } from "@/components/ui/button";
import { Empty, Field, inputCls, Modal, PageHeader, Textarea, useToast } from "@/components/ui/kit";
import { api } from "@/lib/api-client";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";

interface Plan {
  subscription: { plan: string; planCode: string; expiresAt: string; state: string; daysLeft: number } | null;
  usage: { label: string; used: number; max: number }[];
  plans: { code: string; name: string; pricePaise: number; intervalDays: number; maxTables: number; maxStaff: number; maxMenuItems: number }[];
  addon: { name: string; pricePaise: number; intervalDays: number; summary: string; note: string; on: boolean };
  invoices: { id: string; number: string; totalPaise: number; status: string; issuedAt: string }[];
}
interface Ticket { id: string; subject: string; status: string; updatedAt: string; messages: Message[] }

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const STATE: Record<string, string> = { trialing: "Free trial", active: "Active", grace: "Payment due", expired: "Expired", none: "" };
const card = "rounded-2xl border bg-card p-5 shadow-card";

export function Account({ plan, tickets, contact, email, impersonating }: { plan: Plan | null; tickets: Ticket[] | null; contact: { name: string; email: string; phone: string }; email: string; impersonating: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [creating, setCreating] = useState(false);

  const send = async (e: FormEvent<HTMLFormElement>, path: string, ok: string, after?: () => void) => {
    e.preventDefault();
    const form = e.currentTarget;
    try {
      await api(path, { json: Object.fromEntries(new FormData(form)) });
      form.reset(); after?.(); toast("ok", ok); router.refresh();
    } catch (err) { toast("err", (err as Error).message); }
  };

  return (
    <>
      <PageHeader title="Account & support" sub={email} />
      <div className="space-y-5">
        {plan && (
          <section className={card}>
            <h2 className="font-serif text-xl font-semibold">Your plan</h2>
            {plan.subscription ? (
              <>
                <p className="mt-1">
                  <b>{plan.subscription.plan}</b> · <span className={cn("font-semibold", ["grace", "expired"].includes(plan.subscription.state) ? "text-destructive" : "text-success")}>{STATE[plan.subscription.state]}</span>
                  <span className="text-muted-foreground"> · {plan.subscription.state === "expired" ? "ended" : "until"} {day(plan.subscription.expiresAt)}{plan.subscription.daysLeft > 0 && ` (${plan.subscription.daysLeft} days left)`}</span>
                </p>
                {plan.subscription.state === "expired" && <p className="mt-2 rounded-lg bg-cherry-50 p-3 text-sm text-cherry-800">Guests can no longer order from their tables. Billing at the counter still works. Contact us to renew.</p>}
                <div className="mt-4 grid gap-4 sm:grid-cols-3">
                  {plan.usage.map((u) => (
                    <div key={u.label}>
                      <p className="flex justify-between text-sm"><span className="font-semibold">{u.label}</span><span className="tabular-nums text-muted-foreground">{u.used} / {u.max}</span></p>
                      <div className="mt-1 h-2 rounded-full bg-cream-200"><div className="h-2 rounded-full bg-cherry-600" style={{ width: `${Math.min(100, (u.used / Math.max(1, u.max)) * 100)}%` }} /></div>
                    </div>
                  ))}
                </div>
              </>
            ) : <p className="mt-1 text-muted-foreground">No plan assigned — no limits apply.</p>}

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              {plan.plans.map((p) => (
                <div key={p.code} className={cn("rounded-xl border p-4", p.code === plan.subscription?.planCode && "border-cherry-600 ring-2 ring-cherry-100")}>
                  <p className="font-serif text-lg font-semibold">{p.name}</p>
                  <p className="text-2xl font-bold">{p.pricePaise ? formatINR(p.pricePaise) : "Free"}<span className="text-sm font-normal text-muted-foreground">{p.pricePaise ? ` / ${p.intervalDays} days` : ""}</span></p>
                  <p className="mt-1 text-sm text-muted-foreground">{p.maxTables} tables · {p.maxStaff} staff · {p.maxMenuItems} items</p>
                  <p className="text-sm text-muted-foreground">UPI payments: not included</p>
                </div>
              ))}
            </div>

            <div className={cn("mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4", plan.addon.on && "border-cherry-600 ring-2 ring-cherry-100")}>
              <div className="min-w-0">
                <p className="font-serif text-lg font-semibold">Add-on: {plan.addon.name}</p>
                <p className="text-sm text-muted-foreground">{plan.addon.summary}</p>
                <p className="mt-1 text-sm font-semibold">{plan.addon.note}</p>
              </div>
              <div className="text-right">
                <p className="text-2xl font-bold">{formatINR(plan.addon.pricePaise)}<span className="text-sm font-normal text-muted-foreground"> / {plan.addon.intervalDays} days</span></p>
                <p className={cn("text-sm font-bold", plan.addon.on ? "text-success" : "text-muted-foreground")}>{plan.addon.on ? "ON for your café" : "Not switched on · ask us to add it"}</p>
              </div>
            </div>

            {plan.invoices.length > 0 && (
              <ul className="mt-5 divide-y border-t text-sm">
                {plan.invoices.map((i) => (
                  <li key={i.id} className="flex justify-between gap-3 py-2"><span className="font-semibold">{i.number}</span><span className="text-muted-foreground">{day(i.issuedAt)}</span><span className="tabular-nums">{formatINR(i.totalPaise)}</span><span className={i.status === "DUE" ? "font-bold text-destructive" : "text-muted-foreground"}>{i.status}</span></li>
                ))}
              </ul>
            )}
          </section>
        )}

        {tickets && (
          <section className={card}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-serif text-xl font-semibold">Help from {contact.name}</h2>
                {(contact.email || contact.phone) && <p className="text-sm text-muted-foreground">{[contact.email, contact.phone].filter(Boolean).join(" · ")}</p>}
              </div>
              <Button onClick={() => setCreating(true)}><Plus /> New ticket</Button>
            </div>
            <div className="mt-4 space-y-3">
              {tickets.map((t) => (
                <details key={t.id} className="rounded-xl border p-4">
                  <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 font-semibold">
                    {t.subject}<span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-bold", STATUS_STYLE[t.status])}>{t.status === "PENDING" ? "ANSWERED" : t.status}</span>
                  </summary>
                  <div className="mt-3 space-y-3">
                    <TicketThread messages={t.messages} mine="cafe" />
                    {t.status !== "CLOSED" && (
                      <form onSubmit={(e) => send(e, `/api/v1/tickets/${t.id}`, "Sent")} className="flex gap-2">
                        <input name="body" required maxLength={2000} placeholder="Reply…" aria-label="Reply" className={inputCls} /><Button type="submit">Send</Button>
                      </form>
                    )}
                  </div>
                </details>
              ))}
              {!tickets.length && <Empty icon={<LifeBuoy />} title="No tickets" sub="Stuck on something? Open a ticket and we'll reply here." />}
            </div>
          </section>
        )}

        {!impersonating && (
          <section className={card}>
            <h2 className="font-serif text-xl font-semibold">Change password</h2>
            <form onSubmit={(e) => send(e, "/api/v1/me/password", "Password changed — please sign in again", () => setTimeout(() => signOut({ redirectTo: "/login" }), 1200))} className="mt-3 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <Field label="Current password"><input name="current" type="password" required autoComplete="current-password" className={inputCls} /></Field>
              <Field label="New password"><input name="next" type="password" required minLength={8} autoComplete="new-password" className={inputCls} /></Field>
              <Button type="submit" className="h-11">Change</Button>
            </form>
          </section>
        )}
      </div>

      <Modal open={creating} onClose={() => setCreating(false)} title="New support ticket">
        <form onSubmit={(e) => send(e, "/api/v1/tickets", "Ticket sent", () => setCreating(false))} className="space-y-4">
          <Field label="Subject"><input name="subject" required minLength={3} maxLength={100} className={inputCls} /></Field>
          <Field label="What's happening?"><Textarea name="body" required minLength={3} maxLength={2000} rows={5} /></Field>
          <Button type="submit" className="w-full">Send</Button>
        </form>
      </Modal>
    </>
  );
}
