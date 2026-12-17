"use client";

import { MessageSquareText, Star, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Empty, inputCls, PageHeader, Segmented, useToast } from "@/components/ui/kit";
import { api } from "@/lib/api-client";

interface Customers { total: number; repeat: number; customers: { id: string; name: string | null; phone: string; visits: number; points: number; lastVisitAt: string | null }[] }
interface Feedback { average: number | null; count: number; reviews: { id: string; rating: number; comment: string | null; reply: string | null; at: string; table: number | null; guest: string | null }[] }

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export function Guests({ customers, feedback, q, canReply }: { customers: Customers | null; feedback: Feedback; q: string; canReply: boolean }) {
  const [tab, setTab] = useState<"reviews" | "customers">(q ? "customers" : "reviews");
  return (
    <>
      <PageHeader title="Guests & reviews" sub={`${feedback.average ? `${feedback.average} ★ from ${feedback.count} rating${feedback.count === 1 ? "" : "s"}` : "No ratings yet"}${customers ? ` · ${customers.total} guests, ${customers.repeat} came back` : ""}`} />
      {customers && <div className="mb-5"><Segmented value={tab} onChange={setTab} options={[{ value: "reviews", label: "Reviews" }, { value: "customers", label: "Customers" }]} /></div>}

      {tab === "reviews" && (
        feedback.reviews.length ? (
          <ul className="space-y-3">{feedback.reviews.map((r) => <Review key={r.id} review={r} canReply={canReply} />)}</ul>
        ) : (
          <Empty icon={<MessageSquareText />} title="No reviews yet" sub="Guests can rate their visit from the table menu after ordering." />
        )
      )}

      {tab === "customers" && customers && (
        <>
          <form action="/dashboard/guests" className="mb-4 flex gap-2">
            <input name="q" defaultValue={q} placeholder="Search by name or mobile" aria-label="Search customers" className={`${inputCls} max-w-sm`} />
            <Button type="submit" variant="secondary">Search</Button>
          </form>
          {customers.customers.length ? (
            <div className="overflow-x-auto rounded-2xl border bg-card shadow-card">
              <table className="w-full min-w-[520px] text-sm">
                <thead><tr className="border-b text-left text-xs tracking-wide text-ink-500 uppercase"><th className="p-3">Guest</th><th className="p-3">Mobile</th><th className="p-3 text-right">Visits</th><th className="p-3 text-right">Points</th><th className="p-3 text-right">Last visit</th></tr></thead>
                <tbody>
                  {customers.customers.map((c) => (
                    <tr key={c.id} className="border-b last:border-0">
                      <td className="p-3 font-semibold">{c.name ?? "—"}</td><td className="p-3 tabular-nums">{c.phone}</td>
                      <td className="p-3 text-right tabular-nums">{c.visits}</td><td className="p-3 text-right tabular-nums">{c.points}</td>
                      <td className="p-3 text-right">{c.lastVisitAt ? day(c.lastVisitAt) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon={<Users />} title={q ? "No match" : "No customers yet"} sub="Guests appear here when a mobile number is added to their order or bill." />
          )}
        </>
      )}
    </>
  );
}

function Review({ review: r, canReply }: { review: Feedback["reviews"][number]; canReply: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-2xl border bg-card p-4 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex gap-0.5" aria-label={`${r.rating} out of 5 stars`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} className={n <= r.rating ? "size-4 fill-amber-500 text-amber-500" : "size-4 text-cream-400"} />)}</span>
        <span className="text-xs text-muted-foreground">{[r.guest, r.table != null && `Table ${r.table}`, day(r.at)].filter(Boolean).join(" · ")}</span>
      </div>
      {r.comment && <p className="mt-2">{r.comment}</p>}
      {r.reply && <p className="mt-2 border-l-2 border-cherry-300 pl-3 text-sm text-muted-foreground"><b className="text-foreground">Your note:</b> {r.reply}</p>}
      {canReply && !r.reply && (open ? (
        <form className="mt-3 flex gap-2" onSubmit={async (e) => {
          e.preventDefault();
          try { await api(`/api/v1/feedback/${r.id}`, { method: "PATCH", json: { reply: text } }); toast("ok", "Saved"); router.refresh(); } catch (err) { toast("err", (err as Error).message); }
        }}>
          <input value={text} onChange={(e) => setText(e.target.value)} required maxLength={500} aria-label="Reply" className={inputCls} placeholder="What did you do about it?" />
          <Button type="submit">Save</Button>
        </form>
      ) : <button onClick={() => setOpen(true)} className="mt-2 text-sm font-semibold text-primary hover:underline">Add a reply note</button>)}
    </li>
  );
}
