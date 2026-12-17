"use client";

import { Check, Pause, Play, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/status-badge";
import { ReasonDialog } from "@/components/admin/reason-dialog";
import type { CafeStatus } from "@/generated/prisma/enums";
import { bulkApprove, bulkReactivate, bulkReject, bulkSuspend } from "@/app/admin/actions";

export interface CafeRow {
  id: string;
  name: string;
  slug: string;
  locality: string | null;
  city: string;
  status: CafeStatus;
  owner: string;
  phone: string;
  plan: string;
  createdAt: string;
}

export function CafesTable({ rows, header }: { rows: CafeRow[]; header: React.ReactNode }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const ids = useMemo(() => [...selected], [selected]);
  const all = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-card">
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-cherry-50 px-4 py-2.5" role="region" aria-label="Bulk actions">
          <span className="mr-2 text-sm font-semibold text-cherry-900">{selected.size} selected</span>
          <form action={bulkApprove}>{ids.map((i) => <input key={i} type="hidden" name="ids" value={i} />)}
            <Button size="sm" variant="primary" type="submit"><Check /> Approve</Button></form>
          <form action={bulkReactivate}>{ids.map((i) => <input key={i} type="hidden" name="ids" value={i} />)}
            <Button size="sm" variant="outline" type="submit"><Play /> Reactivate</Button></form>
          <ReasonDialog size="sm" trigger={<><X /> Reject</>} title={`Reject ${selected.size} café(s)`} description="Each owner is told this reason and can fix and resubmit."
            confirmLabel="Reject" action={bulkReject} fields={{ ids }} />
          <ReasonDialog size="sm" trigger={<><Pause /> Suspend</>} title={`Suspend ${selected.size} café(s)`} description="Suspended cafés are signed out immediately and cannot take orders."
            confirmLabel="Suspend" action={bulkSuspend} fields={{ ids }} />
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSelected(new Set())}>Clear</Button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[46rem] text-left text-sm">
          <thead className="border-b bg-cream-200/60 text-xs tracking-wide text-ink-500 uppercase">
            <tr>
              <th className="w-10 px-4 py-3">
                <input type="checkbox" aria-label="Select all on this page" className="size-4 accent-cherry-600" checked={all}
                  onChange={() => setSelected(all ? new Set() : new Set(rows.map((r) => r.id)))} />
              </th>
              {header}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id} onClick={() => router.push(`/admin/cafes/${r.id}`)}
                className={`cursor-pointer ${selected.has(r.id) ? "bg-cherry-50/60" : "hover:bg-cream-200/60"}`}>
                <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${r.name}`} className="size-4 accent-cherry-600" checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>
                <td className="px-4 py-3">
                  <Link href={`/admin/cafes/${r.id}`} className="font-semibold text-ink-900 hover:text-primary hover:underline">{r.name}</Link>
                  <p className="text-xs text-muted-foreground">/{r.slug}</p>
                </td>
                <td className="px-4 py-3"><p>{r.owner}</p><p className="text-xs text-muted-foreground">{r.phone}</p></td>
                <td className="px-4 py-3">{r.locality ? `${r.locality}, ` : ""}{r.city}</td>
                <td className="px-4 py-3">{r.plan}</td>
                <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{r.createdAt}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-14 text-center text-muted-foreground">No cafés match these filters.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
