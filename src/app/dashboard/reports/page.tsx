import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Heatmap, RankBars, SalesBars } from "@/components/charts";
import { PrintButton } from "@/app/dashboard/tables/qr/print-button";
import { formatINR } from "@/lib/money";
import { todayIST } from "@/lib/reservation-rules";
import { cn } from "@/lib/utils";
import { requirePage } from "@/server/auth/page-guard";
import { runWithTenant } from "@/server/db/context";
import { addDays, parseRange, salesReport, type Bucket, type Section } from "@/server/owner/reports";

export const metadata: Metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

const nice = (period: string, by: Bucket) =>
  by === "month"
    ? new Date(`${period}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" })
    : `${by === "week" ? "w/c " : ""}${new Date(`${period}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })}`;

export default async function ReportsPage({ searchParams }: PageProps<"/dashboard/reports">) {
  const p = await requirePage({ permission: "reports.view" });
  const q = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const by: Bucket = one(q.by) === "week" ? "week" : one(q.by) === "month" ? "month" : "day";
  let range;
  try { range = parseRange(one(q.from), one(q.to)); } catch { range = parseRange(); }
  const r = await runWithTenant({ cafeId: p.cafeId!, actorType: "user", actorId: p.userId }, () => salesReport(range, by));

  const today = todayIST();
  const presets = [
    { label: "Today", from: today, to: today, by: "day" },
    { label: "7 days", from: addDays(today, -6), to: today, by: "day" },
    { label: "30 days", from: addDays(today, -29), to: today, by: "day" },
    { label: "This year", from: `${today.slice(0, 4)}-01-01`, to: today, by: "month" },
  ];
  const csv = (s: Section) => (
    <a href={`/api/v1/reports?from=${range.from}&to=${range.to}&by=${by}&csv=${s}`} className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline print:hidden"><Download className="size-3.5" /> Excel (CSV)</a>
  );
  const stats = [
    ["Sales", formatINR(r.summary.sales)],
    ["Bills", String(r.summary.bills)],
    ["Average bill", formatINR(r.summary.average)],
    ["GST collected", formatINR(r.summary.cgst + r.summary.sgst)],
    ["Discounts given", formatINR(r.summary.discount)],
    ["Tips", formatINR(r.summary.tips)],
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-semibold sm:text-4xl">Reports</h1>
          <p className="mt-1 text-muted-foreground">{nice(range.from, "day")} – {nice(range.to, "day")} · paid bills only</p>
        </div>
        <PrintButton />
      </div>

      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {presets.map((x) => {
          const on = x.from === range.from && x.to === range.to && x.by === by;
          return <Link key={x.label} href={`/dashboard/reports?from=${x.from}&to=${x.to}&by=${x.by}`} className={cn("rounded-full border px-4 py-2 text-sm font-semibold", on ? "border-cherry-600 bg-cherry-600 text-white" : "bg-card hover:bg-cream-200")}>{x.label}</Link>;
        })}
        <form className="ml-auto flex flex-wrap items-center gap-2" action="/dashboard/reports">
          <input type="date" name="from" defaultValue={range.from} max={today} aria-label="From" className="h-10 rounded-lg border bg-card px-3 text-sm" />
          <input type="date" name="to" defaultValue={range.to} max={today} aria-label="To" className="h-10 rounded-lg border bg-card px-3 text-sm" />
          <select name="by" defaultValue={by} aria-label="Group by" className="h-10 rounded-lg border bg-card px-3 text-sm"><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option></select>
          <button className="h-10 rounded-lg bg-ink-900 px-4 text-sm font-semibold text-cream-50">Show</button>
        </form>
      </div>

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-xl border bg-card p-4 shadow-card">
            <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</dt>
            <dd className="mt-1 text-2xl font-bold">{value}</dd>
          </div>
        ))}
      </dl>

      <Panel title="Sales over time" action={csv("sales")}>
        <SalesBars data={r.periods.map((x) => ({ label: nice(x.period, by), paise: x.paise, bills: x.bills }))} />
      </Panel>

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Top items" action={csv("items")}><RankBars rows={r.items.slice(0, 10).map((i) => ({ name: i.name, paise: i.paise, note: `${i.qty} sold` }))} /></Panel>
        <Panel title="By category" action={csv("categories")}><RankBars rows={r.categories.map((i) => ({ name: i.name, paise: i.paise, note: `${i.qty} sold` }))} /></Panel>
        <Panel title="How guests paid" action={csv("payments")}><RankBars rows={r.modes.map((m) => ({ name: m.name, paise: m.paise, note: `${m.count} payment${m.count === 1 ? "" : "s"}` }))} /></Panel>
        <Panel title="Peak hours" sub="Orders by day and hour"><Heatmap heat={r.heat} /></Panel>
        <Panel title="GST report" action={csv("tax")}>
          <Table head={["Rate", "Taxable value", "CGST", "SGST"]} rows={r.tax.map((t) => [`${t.rateBps / 100}%`, formatINR(t.taxable), formatINR(t.cgst), formatINR(t.sgst)])} />
        </Panel>
        <Panel title="Table turnover" action={csv("tables")}>
          <Table head={["Table", "Visits", "Avg. stay", "Sales"]} rows={r.tables.map((t) => [t.name, String(t.visits), `${t.minutes} min`, formatINR(t.paise)])} />
        </Panel>
      </div>
    </div>
  );
}

function Panel({ title, sub, action, children }: { title: string; sub?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="break-inside-avoid rounded-2xl border bg-card p-5 shadow-card">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="font-serif text-xl font-semibold">{title}{sub && <span className="ml-2 font-sans text-sm font-normal text-muted-foreground">{sub}</span>}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted-foreground">No sales yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="border-b text-left text-xs tracking-wide text-ink-500 uppercase">{head.map((h, i) => <th key={h} className={cn("py-2", i > 0 && "text-right")}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row[0]} className="border-b last:border-0">{row.map((c, i) => <td key={i} className={cn("py-2", i > 0 && "text-right tabular-nums")}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
