"use client";

import { Download, Upload } from "lucide-react";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { inputCls, Modal, Segmented, Select, Switch, useToast } from "@/components/ui/kit";
import { api } from "@/lib/api-client";
import { MENU_COLUMNS } from "@/lib/menu-csv";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";

// ── Import / export ──
interface Preview { create: number; update: number; errors: number; lines: { line: number; category: string; name: string; pricePaise: number; oldPaise: number | null; action: string; errors: string[] }[] }

const template = `data:text/csv;charset=utf-8,${encodeURIComponent(`${MENU_COLUMNS.join(",")}\r\nTiffin,,Benne Dose,,Butter dosa,70,,Veg,5,10,Dosa,bestseller,yes\r\nCoffee,,Filter Coffee,,,25,Small:25|Large:40,Veg,5,5,Counter,,yes\r\n`)}`;

export function ImportExport({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 500_000) return toast("err", "That file is too large (500 KB at most)");
    const text = await file.text();
    setCsv(text); setPreview(null);
    try { setPreview(await api<Preview>("/api/v1/menu/import", { json: { csv: text } })); }
    catch (e) { toast("err", (e as Error).message); }
  };

  const apply = async () => {
    setBusy(true);
    try {
      const r = await api<{ created: number; updated: number }>("/api/v1/menu/import", { json: { csv, apply: true } });
      toast("ok", `${r.created} added, ${r.updated} updated`); onDone(); onClose();
    } catch (e) { toast("err", (e as Error).message); setBusy(false); }
  };

  return (
    <Modal open wide onClose={onClose} title="Import / export menu">
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">Edit your menu in Excel or Google Sheets, save as CSV, and upload it here. Dishes with the same category and name are updated; new ones are added. Nothing is deleted.</p>
        <div className="flex flex-wrap gap-2">
          <a href="/api/v1/menu/export" className={buttonVariants({ variant: "outline" })}><Download /> Download my menu</a>
          <a href={template} download="menu-template.csv" className={buttonVariants({ variant: "ghost" })}>Blank template</a>
          <label className={cn(buttonVariants(), "cursor-pointer")}><Upload /> Choose CSV file<input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} /></label>
        </div>
        {preview && (
          <>
            <p className="font-semibold">{preview.create} new · {preview.update} to update{preview.errors > 0 && <span className="text-destructive"> · {preview.errors} with problems</span>}</p>
            <div className="max-h-72 overflow-auto rounded-xl border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-cream-200"><tr className="text-left"><th className="p-2">Line</th><th className="p-2">Dish</th><th className="p-2 text-right">Price</th><th className="p-2">Result</th></tr></thead>
                <tbody>
                  {preview.lines.map((l) => (
                    <tr key={l.line} className={cn("border-t", l.action === "error" && "bg-cherry-50")}>
                      <td className="p-2">{l.line}</td>
                      <td className="p-2"><b>{l.name || "—"}</b> <span className="text-muted-foreground">{l.category}</span></td>
                      <td className="p-2 text-right tabular-nums">{l.oldPaise != null && l.oldPaise !== l.pricePaise && <s className="mr-1 text-muted-foreground">{formatINR(l.oldPaise)}</s>}{formatINR(l.pricePaise)}</td>
                      <td className="p-2">{l.action === "error" ? <span className="text-destructive">{l.errors.join("; ")}</span> : l.action === "create" ? "New" : "Update"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Button className="w-full" disabled={busy || preview.errors > 0} onClick={apply}>{preview.errors ? "Fix the problems and upload again" : "Import"}</Button>
          </>
        )}
      </div>
    </Modal>
  );
}

// ── Bulk price change ──
export function PriceChanger({ categories, onClose, onDone }: { categories: { id: string; name: string }[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [categoryId, setCategoryId] = useState("");
  const [type, setType] = useState<"PERCENT" | "FLAT">("PERCENT");
  const [value, setValue] = useState("");
  const [roundTo, setRoundTo] = useState(100);
  const [changes, setChanges] = useState<{ id: string; name: string; oldPaise: number; newPaise: number }[] | null>(null);

  const send = async (apply: boolean) => {
    try {
      const r = await api<{ changes: NonNullable<typeof changes> }>("/api/v1/menu/prices", { json: { categoryIds: categoryId ? [categoryId] : [], type, value: Number(value), roundTo, apply } });
      if (!apply) return setChanges(r.changes);
      toast("ok", `${r.changes.length} price(s) updated`); onDone(); onClose();
    } catch (e) { toast("err", (e as Error).message); }
  };
  const edit = <T,>(set: (v: T) => void) => (v: T) => { set(v); setChanges(null); };

  return (
    <Modal open onClose={onClose} title="Change prices">
      <div className="space-y-4">
        <Select value={categoryId} onChange={(e) => edit(setCategoryId)(e.target.value)} aria-label="Which items">
          <option value="">Whole menu</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <div className="flex flex-wrap items-center gap-3">
          <Segmented value={type} onChange={edit(setType)} options={[{ value: "PERCENT", label: "By %" }, { value: "FLAT", label: "By ₹" }]} />
          <input type="number" value={value} onChange={(e) => edit(setValue)(e.target.value)} placeholder={type === "PERCENT" ? "e.g. 10 or -5" : "e.g. 5 or -2"} aria-label="Change" className={cn(inputCls, "w-40")} />
          <Select value={roundTo} onChange={(e) => edit(setRoundTo)(Number(e.target.value))} aria-label="Rounding" className="w-44">
            <option value={100}>Round to ₹1</option><option value={500}>Round to ₹5</option><option value={1000}>Round to ₹10</option><option value={1}>No rounding</option>
          </Select>
        </div>
        <Button variant="outline" disabled={!Number(value)} onClick={() => send(false)}>Preview</Button>
        {changes && (
          <>
            <ul className="max-h-60 divide-y overflow-auto rounded-xl border text-sm">
              {changes.map((c) => <li key={c.id} className="flex justify-between gap-3 px-3 py-2"><span>{c.name}</span><span className="tabular-nums"><s className="text-muted-foreground">{formatINR(c.oldPaise)}</s> → <b>{formatINR(c.newPaise)}</b></span></li>)}
              {!changes.length && <li className="px-3 py-4 text-center text-muted-foreground">No prices would change.</li>}
            </ul>
            <Button className="w-full" disabled={!changes.length} onClick={() => send(true)}>Apply to {changes.length} item(s)</Button>
          </>
        )}
      </div>
    </Modal>
  );
}

// ── Category schedule ("breakfast only") ──
export interface Schedule { from: string; to: string; days: number[] }
const DAYS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function ScheduleFields({ value, onChange }: { value: Schedule | null; onChange: (s: Schedule | null) => void }) {
  return (
    <div className="space-y-3 rounded-lg bg-cream-100 px-4 py-3">
      <label className="flex items-center justify-between gap-3 text-sm font-semibold">
        <span>Only at certain times<span className="block text-xs font-normal text-muted-foreground">For example breakfast from 7:00 to 11:30.</span></span>
        <Switch checked={!!value} label="Only at certain times" onChange={(v) => onChange(v ? { from: "07:00", to: "11:30", days: [0, 1, 2, 3, 4, 5, 6] } : null)} />
      </label>
      {value && (
        <div className="flex flex-wrap items-center gap-2">
          <input type="time" aria-label="From" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} className={cn(inputCls, "w-32")} />
          <span className="text-sm">to</span>
          <input type="time" aria-label="To" value={value.to} onChange={(e) => onChange({ ...value, to: e.target.value })} className={cn(inputCls, "w-32")} />
          <div className="flex gap-1">
            {DAYS.map((d, i) => {
              const on = value.days.includes(i);
              return <button key={i} type="button" aria-label={DAY_NAMES[i]} aria-pressed={on} onClick={() => onChange({ ...value, days: on ? value.days.filter((x) => x !== i) : [...value.days, i] })} className={cn("size-8 rounded-full text-xs font-bold", on ? "bg-cherry-600 text-white" : "bg-cream-300")}>{d}</button>;
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Price history ──
export function PriceHistory({ itemId }: { itemId: string }) {
  const [rows, setRows] = useState<{ id: string; oldPaise: number; newPaise: number; at: string; by: string | null }[] | null>(null);
  if (!rows) {
    return <button type="button" className="text-sm font-semibold text-primary hover:underline" onClick={() => api<{ history: NonNullable<typeof rows> }>(`/api/v1/menu/items/${itemId}/prices`).then((r) => setRows(r.history)).catch(() => setRows([]))}>Show price history</button>;
  }
  return (
    <ul className="space-y-1 text-sm">
      {rows.map((r) => <li key={r.id} className="flex justify-between gap-3"><span className="text-muted-foreground">{new Date(r.at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}{r.by && ` · ${r.by}`}</span><span className="tabular-nums">{formatINR(r.oldPaise)} → <b>{formatINR(r.newPaise)}</b></span></li>)}
      {!rows.length && <li className="text-muted-foreground">The price has never changed.</li>}
    </ul>
  );
}
