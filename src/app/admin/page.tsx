import { ArrowRight, Clock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GrowthChart } from "@/components/admin/growth-chart";
import { formatINR } from "@/lib/money";
import { requirePage } from "@/server/auth/page-guard";
import { platformStats } from "@/server/platform/cafes";

export const metadata: Metadata = { title: "Overview" };
export const dynamic = "force-dynamic";

function ago(d: Date | null) {
  if (!d) return "";
  const h = Math.floor((Date.now() - d.getTime()) / 3_600_000);
  return h < 1 ? "just now" : h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}

export default async function AdminHome() {
  const p = await requirePage({ roles: ["SUPER_ADMIN"] });
  const s = await platformStats();
  const stats = [
    { label: "Total cafés", value: s.total, hint: `${s.counts.APPROVED} live` },
    { label: "Pending approval", value: s.counts.PENDING, hint: s.counts.PENDING ? "Needs review" : "All caught up", accent: s.counts.PENDING > 0 },
    { label: "Active subscriptions", value: s.activeSubs, hint: "Trial + paid" },
    { label: "Platform revenue", value: formatINR(s.revenuePaise, { compact: true }), hint: "Paid invoices" },
    { label: "Orders today", value: s.ordersToday, hint: "Across all cafés" },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div>
        <p className="text-sm font-semibold text-primary">Overview</p>
        <h1 className="mt-1 font-serif text-4xl font-semibold">Welcome back, {p.name.split(" ")[0]}</h1>
      </div>

      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {stats.map((x) => (
          <div key={x.label} className={`rounded-xl border p-5 shadow-card ${x.accent ? "border-cherry-200 bg-cherry-50" : "bg-card"}`}>
            <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{x.label}</dt>
            <dd className="mt-1.5 font-serif text-3xl font-semibold">{x.value}</dd>
            <p className="mt-1 text-xs text-muted-foreground">{x.hint}</p>
          </div>
        ))}
      </dl>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <section className="rounded-xl border bg-card p-6 shadow-card">
          <h2 className="font-serif text-xl font-semibold">New cafés per week</h2>
          <p className="mb-4 text-sm text-muted-foreground">Registrations over the last 8 weeks</p>
          <GrowthChart data={s.growth} />
        </section>

        <section className="rounded-xl border bg-card p-6 shadow-card">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-serif text-xl font-semibold">Awaiting review</h2>
            <Link href="/admin/cafes?status=PENDING" className="text-sm font-semibold text-primary hover:underline">View all</Link>
          </div>
          {s.pending.length === 0 ? (
            <p className="rounded-lg bg-cream-200 p-4 text-sm text-muted-foreground">Nothing waiting — every registration has been reviewed. ☕</p>
          ) : (
            <ul className="divide-y">
              {s.pending.map((c) => (
                <li key={c.id}>
                  <Link href={`/admin/cafes/${c.id}`} className="group flex items-center gap-3 py-3">
                    <span className="flex size-9 items-center justify-center rounded-lg bg-amber-100 text-amber-900"><Clock className="size-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{c.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{c.users[0]?.name} · {c.locality} · {ago(c.submittedAt)}</span>
                    </span>
                    <ArrowRight className="size-4 text-ink-300 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
