import type { Metadata } from "next";
import Link from "next/link";
import { requirePage } from "@/server/auth/page-guard";
import { listAudit } from "@/server/platform/cafes";

export const metadata: Metadata = { title: "Audit log" };
export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const GROUPS = [["", "Everything"], ["cafe.", "Café lifecycle"], ["impersonation.", "Impersonation"], ["user.", "Users"]] as const;

export default async function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  await requirePage({ roles: ["SUPER_ADMIN"] });
  const sp = await searchParams;
  const action = one(sp.action) ?? "";
  const data = await listAudit({ page: Number(one(sp.page)) || 1, action: action || undefined });
  const link = (over: Record<string, string | number>) => `/admin/audit?${new URLSearchParams({ action, page: String(data.page), ...Object.fromEntries(Object.entries(over).map(([k, v]) => [k, String(v)])) })}`;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <p className="text-sm font-semibold text-primary">Security</p>
        <h1 className="mt-1 font-serif text-4xl font-semibold">Audit log</h1>
        <p className="mt-1 text-muted-foreground">Every administrative action, newest first. Entries can&apos;t be edited or deleted.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {GROUPS.map(([v, label]) => (
          <Link key={v} href={link({ action: v, page: 1 })}
            className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${action === v ? "border-cherry-600 bg-cherry-600 text-primary-foreground" : "bg-card hover:bg-cream-200"}`}>{label}</Link>
        ))}
      </div>
      <div className="overflow-x-auto rounded-xl border bg-card shadow-card">
        <table className="w-full min-w-[44rem] text-left text-sm">
          <thead className="border-b bg-cream-200/60 text-xs tracking-wide text-ink-500 uppercase">
            <tr><th className="px-4 py-3">When</th><th className="px-4 py-3">Action</th><th className="px-4 py-3">By</th><th className="px-4 py-3">Café</th><th className="px-4 py-3">Details</th></tr>
          </thead>
          <tbody className="divide-y">
            {data.rows.map((r) => {
              const meta = r.meta as { reason?: string; from?: string; to?: string };
              return (
                <tr key={r.id} className="align-top">
                  <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{r.createdAt.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</td>
                  <td className="px-4 py-3 font-semibold">{r.action}</td>
                  <td className="px-4 py-3">{r.actor?.name ?? "system"}<span className="block text-xs text-muted-foreground">{r.actorRole?.toLowerCase()}{r.ip ? ` · ${r.ip}` : ""}</span></td>
                  <td className="px-4 py-3">{r.cafe ? <Link className="text-primary hover:underline" href={`/admin/cafes/${r.cafe.id}`}>{r.cafe.name}</Link> : "—"}</td>
                  <td className="px-4 py-3 text-muted-foreground">{meta.from && meta.to ? `${meta.from} → ${meta.to}` : ""}{meta.reason ? ` — “${meta.reason}”` : ""}</td>
                </tr>
              );
            })}
            {data.rows.length === 0 && <tr><td colSpan={5} className="px-4 py-14 text-center text-muted-foreground">No entries.</td></tr>}
          </tbody>
        </table>
      </div>
      <nav className="flex items-center justify-between text-sm">
        <p className="text-muted-foreground">{data.total} entries · page {data.page} of {data.pages}</p>
        <div className="flex gap-2">
          {data.page > 1 && <Link href={link({ page: data.page - 1 })} className="rounded-lg border bg-card px-3.5 py-2 font-semibold hover:bg-cream-200">Previous</Link>}
          {data.page < data.pages && <Link href={link({ page: data.page + 1 })} className="rounded-lg border bg-card px-3.5 py-2 font-semibold hover:bg-cream-200">Next</Link>}
        </div>
      </nav>
    </div>
  );
}
