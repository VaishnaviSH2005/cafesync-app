import Link from "next/link";
import { RankBars } from "@/components/charts";
import { formatINR } from "@/lib/money";
import type { todaySnapshot } from "@/server/owner/reports";
import { LiveRefresh } from "./live-refresh";

type Snapshot = Awaited<ReturnType<typeof todaySnapshot>>;

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;

export function Today({ data, live }: { data: Snapshot; live: boolean }) {
  const tiles = [
    ["Sales today", formatINR(data.salesPaise), `${data.bills} paid bill${data.bills === 1 ? "" : "s"}`],
    ["Orders", String(data.orders), "placed today"],
    ["Average bill", formatINR(data.averagePaise), "per paid bill"],
    ["Active tables", String(data.activeTables), "seated right now"],
  ];
  const max = Math.max(1, ...data.hours);
  const first = data.hours.findIndex((n) => n > 0);
  const from = first < 0 ? 8 : Math.min(first, 8);
  const shown = data.hours.slice(from, Math.max(22, data.hours.reduce((last, n, i) => (n ? i + 1 : last), 0)));

  return (
    <section aria-label="Today" className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-serif text-2xl font-semibold">Today</h2>
        {live && <LiveRefresh />}
      </div>
      <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {tiles.map(([label, value, sub]) => (
          <div key={label} className="rounded-xl border bg-card p-4 shadow-card">
            <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</dt>
            <dd className="mt-1 text-3xl font-bold">{value}</dd>
            <dd className="text-sm text-muted-foreground">{sub}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="rounded-xl border bg-card p-5 shadow-card">
          <h3 className="mb-3 font-serif text-lg font-semibold">Top dishes</h3>
          <RankBars rows={data.topItems.map((i) => ({ name: i.name, paise: i.paise, note: `×${i.qty}` }))} empty="Nothing billed yet today." />
        </div>
        <div className="rounded-xl border bg-card p-5 shadow-card">
          <h3 className="mb-3 font-serif text-lg font-semibold">Orders by hour</h3>
          <div className="flex h-32 items-end gap-0.5" role="img" aria-label={`Orders per hour today, busiest hour had ${Math.max(0, ...data.hours)}`}>
            {shown.map((n, i) => (
              <div key={i} title={`${hourLabel(from + i)}: ${n} order${n === 1 ? "" : "s"}`} className="flex h-full flex-1 items-end">
                <div className={n ? "w-full rounded-t-[4px] bg-cherry-600" : "w-full bg-cream-300"} style={{ height: n ? `${Math.max(6, (n / max) * 100)}%` : 2 }} />
              </div>
            ))}
          </div>
          <p className="mt-1 flex justify-between text-[11px] text-muted-foreground"><span>{hourLabel(from)}</span><span>{hourLabel(from + shown.length - 1)}</span></p>
        </div>
        <div className="rounded-xl border bg-card p-5 shadow-card">
          <h3 className="mb-3 font-serif text-lg font-semibold">Latest orders</h3>
          {data.recent.length ? (
            <ul className="divide-y text-sm">
              {data.recent.map((o) => (
                <li key={o.id}>
                  <Link href="/dashboard/orders?scope=today" className="flex items-center justify-between gap-2 py-1.5 hover:bg-cream-100">
                    <span className="font-semibold">#{o.orderNo} · {o.table}</span>
                    <span className="text-xs text-muted-foreground">{o.status.replace(/_/g, " ").toLowerCase()} · {time(o.at)}</span>
                    <span className="tabular-nums">{formatINR(o.paise)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="py-6 text-center text-sm text-muted-foreground">No orders yet.</p>}
        </div>
      </div>
    </section>
  );
}
