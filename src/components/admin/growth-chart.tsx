"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export function GrowthChart({ data }: { data: Array<{ label: string; cafes: number }> }) {
  return (
    <div className="h-56" role="img" aria-label="New café registrations per week, last 8 weeks">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: -22, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--cream-300)" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--ink-500)", fontSize: 12 }} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: "var(--ink-500)", fontSize: 12 }} />
          <Tooltip cursor={{ fill: "var(--cream-200)" }} contentStyle={{ borderRadius: 10, border: "1px solid var(--cream-300)", background: "var(--cream-50)" }}
            formatter={(v) => [v, "New cafés"]} />
          <Bar dataKey="cafes" fill="var(--cherry-600)" radius={[6, 6, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
