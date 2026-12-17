"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatINR } from "@/lib/money";

/** Charts here show one measure each, so they all use the single brand hue; text stays in ink. */

const compact = (paise: number) => {
  const r = paise / 100;
  return r >= 100_000 ? `₹${(r / 100_000).toFixed(1)}L` : r >= 1000 ? `₹${(r / 1000).toFixed(1)}k` : `₹${r}`;
};

export function SalesBars({ data }: { data: { label: string; paise: number; bills: number }[] }) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap={2}>
          <CartesianGrid vertical={false} stroke="var(--cream-300)" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--cream-400)" }} tick={{ fill: "var(--ink-500)", fontSize: 12 }} minTickGap={16} />
          <YAxis width={56} tickLine={false} axisLine={false} tick={{ fill: "var(--ink-500)", fontSize: 12 }} tickFormatter={compact} />
          <Tooltip
            cursor={{ fill: "var(--cream-200)" }}
            content={({ active, payload }) => {
              const d = active ? (payload?.[0]?.payload as { label: string; paise: number; bills: number }) : null;
              return d ? (
                <div className="rounded-lg border bg-card px-3 py-2 text-sm shadow-lg">
                  <p className="font-semibold">{d.label}</p>
                  <p>{formatINR(d.paise)}</p>
                  <p className="text-muted-foreground">{d.bills} bill{d.bills === 1 ? "" : "s"}</p>
                </div>
              ) : null;
            }}
          />
          <Bar dataKey="paise" name="Sales" fill="var(--cherry-600)" radius={[4, 4, 0, 0]} maxBarSize={44} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Ranked horizontal bars with the value written beside each — readable without hovering. */
export function RankBars({ rows, empty = "No sales yet." }: { rows: { name: string; paise: number; note?: string }[]; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.paise));
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.name} title={`${r.name}: ${formatINR(r.paise)}${r.note ? ` · ${r.note}` : ""}`}>
          <div className="mb-1 flex justify-between gap-3 text-sm">
            <span className="truncate font-semibold">{r.name}{r.note && <span className="ml-2 font-normal text-muted-foreground">{r.note}</span>}</span>
            <span className="shrink-0">{formatINR(r.paise)}</span>
          </div>
          <div className="h-2 rounded-r-full bg-cream-200"><div className="h-2 rounded-r-[4px] bg-cherry-600" style={{ width: `${Math.max(2, (r.paise / max) * 100)}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SHADES = ["var(--cherry-100)", "var(--cherry-200)", "var(--cherry-400)", "var(--cherry-600)", "var(--cherry-800)"];
const step = (v: number, max: number) => (v === 0 ? "var(--cream-200)" : SHADES[Math.min(4, Math.ceil((v / max) * 5) - 1)]);

/** Orders by weekday and hour: darker = busier. */
export function Heatmap({ heat }: { heat: number[][] }) {
  const max = Math.max(1, ...heat.flat());
  // Show only the hours the café actually trades in.
  const used = heat[0].map((_, h) => heat.some((d) => d[h] > 0));
  const first = used.indexOf(true), last = used.lastIndexOf(true);
  if (first < 0) return <p className="py-6 text-center text-sm text-muted-foreground">No orders in this period.</p>;
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const label = (h: number) => `${h % 12 || 12}${h < 12 ? "a" : "p"}`;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0.5 text-[11px]">
        <thead><tr><th className="sr-only">Day</th>{hours.map((h) => <th key={h} scope="col" className="font-semibold text-ink-500">{label(h)}</th>)}</tr></thead>
        <tbody>
          {heat.map((row, d) => (
            <tr key={d}>
              <th scope="row" className="pr-2 text-left font-semibold text-ink-500">{DAYS[d]}</th>
              {hours.map((h) => <td key={h} title={`${DAYS[d]} ${label(h)}: ${row[h]} order${row[h] === 1 ? "" : "s"}`} className="h-7 min-w-7 rounded-[4px]" style={{ background: step(row[h], max) }}><span className="sr-only">{row[h]}</span></td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 flex items-center justify-end gap-1.5 text-[11px] text-muted-foreground">Quiet {SHADES.map((shade) => <span key={shade} className="size-3 rounded-[3px]" style={{ background: shade }} />)} Busy ({max})</p>
    </div>
  );
}
