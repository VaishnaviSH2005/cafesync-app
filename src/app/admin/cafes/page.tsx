import { ArrowDown, ArrowUp, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CafesTable } from "@/components/admin/cafes-table";
import { Button } from "@/components/ui/button";
import type { CafeStatus } from "@/generated/prisma/enums";
import { requirePage } from "@/server/auth/page-guard";
import { cafeFacets, listCafes, SORTABLE, type SortKey } from "@/server/platform/cafes";

export const metadata: Metadata = { title: "Cafés" };
export const dynamic = "force-dynamic";

const STATUSES: CafeStatus[] = ["PENDING", "APPROVED", "REJECTED", "SUSPENDED"];
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const select = "h-10 rounded-lg border border-input bg-card px-3 text-sm focus-visible:border-cherry-400 focus-visible:ring-4 focus-visible:ring-cherry-100 focus-visible:outline-none";

export default async function CafesPage({ searchParams }: PageProps<"/admin/cafes">) {
  await requirePage({ roles: ["SUPER_ADMIN"] });
  const sp = await searchParams;
  const status = STATUSES.includes(one(sp.status) as CafeStatus) ? (one(sp.status) as CafeStatus) : undefined;
  const sort = SORTABLE.includes(one(sp.sort) as SortKey) ? (one(sp.sort) as SortKey) : undefined;
  const q = { q: one(sp.q), status, city: one(sp.city), plan: one(sp.plan), sort, dir: one(sp.dir) === "asc" ? ("asc" as const) : ("desc" as const), page: Number(one(sp.page)) || 1 };

  const [data, facets] = await Promise.all([listCafes(q), cafeFacets()]);

  const href = (over: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const merged = { q: q.q, status: q.status, city: q.city, plan: q.plan, sort: data.sort, dir: data.dir, page: data.page, ...over };
    for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== "") p.set(k, String(v));
    return `/admin/cafes?${p}`;
  };

  const th = (key: SortKey | null, label: string) => (
    <th scope="col" className="px-4 py-3 font-semibold">
      {key ? (
        <Link href={href({ sort: key, dir: data.sort === key && data.dir === "asc" ? "desc" : "asc", page: 1 })} className="inline-flex items-center gap-1 hover:text-ink-900">
          {label}{data.sort === key && (data.dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
        </Link>
      ) : label}
    </th>
  );

  const done = one(sp.done), failed = one(sp.failed);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <p className="text-sm font-semibold text-primary">Registry</p>
        <h1 className="mt-1 font-serif text-4xl font-semibold">Cafés</h1>
      </div>

      {done !== undefined && (
        <p role="status" className={`rounded-lg px-4 py-3 text-sm font-medium ${Number(failed) ? "bg-amber-100 text-amber-900" : "bg-green-100 text-green-900"}`}>
          {done} updated{Number(failed) ? `, ${failed} skipped${one(sp.why) ? ` — ${one(sp.why)}` : ""}` : ""}.
        </p>
      )}

      <form className="flex flex-wrap items-center gap-2" role="search">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-400" />
          <input name="q" defaultValue={q.q} placeholder="Search name, owner, phone, area…" aria-label="Search cafés"
            className="h-10 w-full rounded-lg border border-input bg-card pr-3 pl-9 text-sm focus-visible:border-cherry-400 focus-visible:ring-4 focus-visible:ring-cherry-100 focus-visible:outline-none" />
        </div>
        <select name="status" defaultValue={q.status ?? ""} aria-label="Status" className={select}>
          <option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{s[0] + s.slice(1).toLowerCase()}</option>)}
        </select>
        <select name="city" defaultValue={q.city ?? ""} aria-label="City" className={select}>
          <option value="">All cities</option>{facets.cities.map((c) => <option key={c}>{c}</option>)}
        </select>
        <select name="plan" defaultValue={q.plan ?? ""} aria-label="Plan" className={select}>
          <option value="">All plans</option>{facets.plans.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
        </select>
        <Button type="submit" size="sm" className="h-10">Apply</Button>
        {(q.q || q.status || q.city || q.plan) && <Link href="/admin/cafes" className="text-sm font-semibold text-primary hover:underline">Clear</Link>}
      </form>

      <CafesTable
        header={<>{th("name", "Café")}{th(null, "Owner")}{th("city", "Area")}{th(null, "Plan")}{th("status", "Status")}{th("createdAt", "Registered")}</>}
        rows={data.rows.map((c) => ({
          id: c.id, name: c.name, slug: c.slug, locality: c.locality, city: c.city, status: c.status,
          owner: c.users[0]?.name ?? "—", phone: c.users[0]?.phone ?? "",
          plan: c.subscriptions[0]?.plan.name ?? "—",
          createdAt: c.createdAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }),
        }))}
      />

      <nav className="flex items-center justify-between text-sm" aria-label="Pagination">
        <p className="text-muted-foreground">{data.total} café{data.total === 1 ? "" : "s"} · page {data.page} of {data.pages}</p>
        <div className="flex gap-2">
          {data.page > 1 ? <Link href={href({ page: data.page - 1 })} className="rounded-lg border bg-card px-3.5 py-2 font-semibold hover:bg-cream-200">Previous</Link> : null}
          {data.page < data.pages ? <Link href={href({ page: data.page + 1 })} className="rounded-lg border bg-card px-3.5 py-2 font-semibold hover:bg-cream-200">Next</Link> : null}
        </div>
      </nav>
    </div>
  );
}
