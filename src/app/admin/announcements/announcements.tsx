"use client";

import { Megaphone, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Empty, Field, inputCls, PageHeader, Textarea, useToast } from "@/components/ui/kit";
import { api } from "@/lib/api-client";

interface Item { id: string; title: string; body: string; plans: string[]; publishedAt: string | null; expiresAt: string | null }

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export function Announcements({ items, plans }: { items: Item[]; plans: { code: string; name: string }[] }) {
  const router = useRouter();
  const toast = useToast();
  const [chosen, setChosen] = useState<string[]>([]);

  const publish = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      await api("/api/admin/announcements", { json: { title: f.get("title"), body: f.get("body"), expiresOn: f.get("expiresOn") || null, plans: chosen } });
      form.reset(); setChosen([]); toast("ok", "Sent to café dashboards"); router.refresh();
    } catch (err) { toast("err", (err as Error).message); }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Announcements" sub="Shown at the top of café dashboards." />
      <form onSubmit={publish} className="mb-8 space-y-4 rounded-2xl border bg-card p-6 shadow-card">
        <Field label="Title"><input name="title" required minLength={3} maxLength={100} className={inputCls} /></Field>
        <Field label="Message"><Textarea name="body" required minLength={3} maxLength={1000} rows={3} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Show until (optional)"><input name="expiresOn" type="date" className={inputCls} /></Field>
          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold text-ink-700">Only for plans (none = everyone)</legend>
            <div className="flex flex-wrap gap-3">
              {plans.map((p) => (
                <label key={p.code} className="flex items-center gap-1.5 text-sm">
                  <input type="checkbox" className="size-4 accent-cherry-600" checked={chosen.includes(p.code)} onChange={(e) => setChosen((s) => (e.target.checked ? [...s, p.code] : s.filter((x) => x !== p.code)))} />{p.name}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <Button type="submit"><Megaphone /> Publish</Button>
      </form>

      {items.length ? (
        <ul className="space-y-3">
          {items.map((a) => (
            <li key={a.id} className="flex items-start gap-3 rounded-xl border bg-card p-4">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{a.title}</p>
                <p className="text-sm whitespace-pre-wrap">{a.body}</p>
                <p className="mt-1 text-xs text-muted-foreground">{a.publishedAt && day(a.publishedAt)} · {a.plans.length ? a.plans.join(", ") : "all cafés"}{a.expiresAt && ` · until ${day(a.expiresAt)}`}</p>
              </div>
              <Button variant="ghost" size="sm" aria-label={`Delete ${a.title}`} onClick={async () => {
                if (!window.confirm("Delete this announcement?")) return;
                try { await api(`/api/admin/announcements/${a.id}`, { method: "DELETE" }); router.refresh(); } catch (e) { toast("err", (e as Error).message); }
              }}><Trash2 /></Button>
            </li>
          ))}
        </ul>
      ) : <Empty icon={<Megaphone />} title="Nothing published yet" />}
    </div>
  );
}
