import { CalendarCheck, Check, Circle, Clock, ExternalLink, FileSearch, LayoutGrid, PartyPopper, UtensilsCrossed, XCircle, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ShiftCard } from "@/components/dashboard/shift-card";
import { Today } from "@/components/dashboard/today";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { db } from "@/server/db/client";
import { runWithTenant } from "@/server/db/context";
import { requirePage } from "@/server/auth/page-guard";
import { activeAnnouncements } from "@/server/owner/care";
import { getOverview } from "@/server/owner/overview";
import { currentSubscription } from "@/server/owner/plan";
import { todaySnapshot } from "@/server/owner/reports";
import { myShift } from "@/server/owner/staff";
import { planState } from "@/lib/plan-rules";

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

const when = (d: Date | null) => (d ? d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");

function Track({ status, submittedAt, decidedAt }: { status: "PENDING" | "REJECTED"; submittedAt: Date | null; decidedAt: Date | null }) {
  const steps = [
    { icon: Check, title: "Registration submitted", sub: when(submittedAt), state: "done" },
    { icon: FileSearch, title: "Under review", sub: status === "PENDING" ? "Our team is verifying your documents" : "Reviewed", state: status === "PENDING" ? "active" : "done" },
    status === "REJECTED"
      ? { icon: XCircle, title: "Changes needed", sub: when(decidedAt), state: "bad" }
      : { icon: PartyPopper, title: "Approved & live", sub: "You'll get an email and SMS", state: "todo" },
  ] as const;
  return (
    <ol className="space-y-0" aria-label="Approval progress">
      {steps.map((s, i) => (
        <li key={s.title} className="flex gap-4">
          <div className="flex flex-col items-center">
            <span className={cn("flex size-10 items-center justify-center rounded-full",
              s.state === "done" && "bg-cherry-600 text-primary-foreground",
              s.state === "active" && "bg-amber-100 text-amber-900 ring-4 ring-amber-50",
              s.state === "bad" && "bg-cherry-100 text-cherry-800",
              s.state === "todo" && "bg-cream-200 text-ink-300")}>
              {s.state === "active" ? <Clock className="size-5 animate-pulse" /> : <s.icon className="size-5" />}
            </span>
            {i < steps.length - 1 && <span className={cn("my-1 w-0.5 flex-1", s.state === "done" ? "bg-cherry-600" : "bg-cream-300")} style={{ minHeight: 28 }} />}
          </div>
          <div className="pb-6">
            <p className="font-semibold text-ink-900">{s.title}</p>
            <p className="text-sm text-muted-foreground">{s.sub}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Stat({ icon: Icon, label, value, sub, href }: { icon: LucideIcon; label: string; value: number | string; sub?: string; href?: string }) {
  const body = (
    <div className="rounded-xl border bg-card p-5 shadow-card transition-shadow hover:shadow-md">
      <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase"><Icon className="size-4 text-cherry-600" />{label}</div>
      <p className="mt-2 font-serif text-4xl font-semibold">{value}</p>
      {sub && <p className="mt-0.5 text-sm text-muted-foreground">{sub}</p>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export default async function DashboardHome() {
  const p = await requirePage();
  const ctx = { cafeId: p.cafeId!, actorType: "user" as const, actorId: p.userId };
  // `await` inside the callback: Prisma queries are lazy and must start while the tenant context is active.
  const cafe = await runWithTenant(ctx, async () =>
    await db.cafe.findFirst({ select: { name: true, tagline: true, status: true, statusReason: true, submittedAt: true, statusChangedAt: true } }),
  );
  if (!cafe) return null;

  if (cafe.status === "PENDING" || cafe.status === "REJECTED") {
    const rejected = cafe.status === "REJECTED";
    return (
      <div className="mx-auto max-w-xl space-y-6">
        <div>
          <p className="text-sm font-semibold text-primary">{cafe.name}</p>
          <h1 className="mt-1 font-serif text-4xl font-semibold">{rejected ? "We need a few changes" : "Pending approval"}</h1>
          <p className="mt-2 text-muted-foreground">
            {rejected ? "Nothing is lost — fix the details below and resubmit." : "Thanks for registering! We usually review new cafés within one working day."}
          </p>
        </div>
        {rejected && (
          <div className="rounded-xl border border-cherry-200 bg-cherry-50 p-5">
            <p className="text-xs font-bold tracking-wide text-cherry-700 uppercase">Reason from our team</p>
            <p className="mt-1 text-[15px] text-cherry-950">{cafe.statusReason}</p>
            <Link href="/dashboard/resubmit" className={cn(buttonVariants(), "mt-4")}>Fix & resubmit</Link>
          </div>
        )}
        <div className="rounded-xl border bg-card p-6 shadow-card">
          <Track status={cafe.status} submittedAt={cafe.submittedAt} decidedAt={cafe.statusChangedAt} />
        </div>
      </div>
    );
  }

  const can = (perm: Parameters<typeof p.permissions.has>[0]) => p.permissions.has(perm);
  const { o, today, shift, notices, plan } = await runWithTenant(ctx, async () => ({
    o: await getOverview(),
    today: can("reports.view") ? await todaySnapshot() : null,
    shift: can("billing.collect") ? await myShift(p.userId) : null,
    notices: await activeAnnouncements(),
    plan: can("cafe.billing.manage") ? planState(await currentSubscription()) : null,
  }));
  const incomplete = o.checklist.filter((c) => !c.done);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-primary capitalize">{p.role === "STAFF" ? "Staff" : p.role.toLowerCase()} · {p.name}</p>
          <h1 className="mt-1 font-serif text-4xl font-semibold">{cafe.name}</h1>
          {cafe.tagline && <p className="mt-1 text-muted-foreground">{cafe.tagline}</p>}
        </div>
        <Link href={`/c/${o.cafe.slug}`} target="_blank" className={buttonVariants({ variant: "outline" })}>
          Your public page <ExternalLink />
        </Link>
      </div>

      {notices.map((n) => (
        <div key={n.id} role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-5 py-4 text-amber-950">
          <p className="font-semibold">{n.title}</p>
          <p className="text-sm whitespace-pre-wrap">{n.body}</p>
        </div>
      ))}

      {plan && (plan.state === "grace" || plan.state === "expired" || (plan.state === "trialing" && plan.daysLeft <= 5)) && (
        <Link href="/dashboard/account" className="block rounded-xl border border-cherry-200 bg-cherry-50 px-5 py-4 text-sm font-semibold text-cherry-800">
          {plan.state === "expired" ? "Your subscription has expired — table ordering is paused." : plan.state === "grace" ? `Your subscription is overdue. ${plan.daysLeft} day(s) before table ordering pauses.` : `Your free trial ends in ${plan.daysLeft} day(s).`} See your plan →
        </Link>
      )}

      {can("billing.collect") && <ShiftCard shift={shift ? JSON.parse(JSON.stringify(shift)) : null} />}
      {today && <Today data={today} live={can("orders.view")} />}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={CalendarCheck} label="Bookings today" value={o.stats.reservationsToday} sub={o.stats.pendingReservations ? `${o.stats.pendingReservations} waiting for your reply` : "All answered"} href={can("reservations.manage") ? "/dashboard/reservations" : undefined} />
        <Stat icon={UtensilsCrossed} label="Menu items" value={o.stats.items} sub={o.stats.soldOut ? `${o.stats.soldOut} sold out` : `${o.stats.categories} categories`} href={can("menu.manage") ? "/dashboard/menu" : undefined} />
        <Stat icon={LayoutGrid} label="Tables" value={o.stats.tables} sub={`${o.stats.tablesPlaced} on the floor plan`} href={can("tables.manage") ? "/dashboard/tables" : undefined} />
        <Stat icon={Clock} label="Orders today" value={o.stats.ordersToday} sub={o.stats.activeOrders ? `${o.stats.activeOrders} in progress` : "Nothing in progress"} href={can("orders.view") ? "/dashboard/orders" : undefined} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <section className="rounded-xl border bg-card p-6 shadow-card">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-serif text-xl font-semibold">{incomplete.length ? "Get your café ready" : "You're all set 🎉"}</h2>
            <span className="text-sm font-semibold text-primary">{o.progress}%</span>
          </div>
          <div className="mb-5 h-2 overflow-hidden rounded-full bg-cream-300"><div className="h-full rounded-full bg-cherry-600 transition-all" style={{ width: `${o.progress}%` }} /></div>
          <ul className="space-y-1">
            {o.checklist.map((c) => (
              <li key={c.id}>
                <Link href={c.href} className="flex items-center gap-3 rounded-lg px-2 py-2.5 text-sm font-medium hover:bg-cream-100">
                  {c.done ? <span className="flex size-5 items-center justify-center rounded-full bg-success text-white"><Check className="size-3" /></span> : <Circle className="size-5 text-cream-400" />}
                  <span className={c.done ? "text-muted-foreground line-through" : ""}>{c.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-xl border bg-card p-6 shadow-card">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-serif text-xl font-semibold">Upcoming bookings</h2>
            {can("reservations.manage") && <Link href="/dashboard/reservations" className="text-sm font-semibold text-primary hover:underline">See all</Link>}
          </div>
          {o.upcoming.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No upcoming bookings. Share your public page so guests can reserve a table.</p>
          ) : (
            <ul className="divide-y">
              {o.upcoming.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-3 text-sm">
                  <div className="w-16 shrink-0 text-center"><p className="font-serif text-lg font-semibold">{r.time}</p><p className="text-[11px] text-muted-foreground">{r.date.slice(5)}</p></div>
                  <div className="min-w-0 flex-1"><p className="truncate font-semibold">{r.guestName}</p><p className="text-xs text-muted-foreground">Table {r.table} · {r.partySize} guests</p></div>
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold uppercase", r.status === "PENDING" ? "bg-amber-100 text-amber-900" : "bg-green-100 text-green-800")}>{r.status.toLowerCase()}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
