"use client";

import { Check, Download, LayoutGrid, List, Loader2, Minus, Plus, Printer, QrCode, RefreshCw, Trash2, Wand2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FloorPlan, tableName, type PlanTable } from "@/components/floor-plan";
import { Button, buttonVariants } from "@/components/ui/button";
import { Empty, Field, inputCls, Modal, PageHeader, Segmented, Select, ToastProvider, useToast } from "@/components/ui/kit";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { listTables } from "@/server/owner/tables";

type Data = Awaited<ReturnType<typeof listTables>>;
type T = Data["tables"][number];

const toPlan = (t: T, zones: Data["zones"], moved?: { x: number; y: number }): PlanTable => ({
  id: t.id, number: t.number, label: t.label, capacity: t.capacity, shape: t.shape as PlanTable["shape"], rotation: t.rotation,
  posX: moved ? moved.x : t.posX, posY: moved ? moved.y : t.posY, zone: zones.find((z) => z.id === t.zoneId)?.name ?? null,
});

export function TablesManager({ data }: { data: Data }) {
  return (
    <ToastProvider>
      <Inner data={data} />
    </ToastProvider>
  );
}

function Inner({ data }: { data: Data }) {
  const router = useRouter();
  const toast = useToast();
  const [view, setView] = useState<"plan" | "list">("plan");
  const [selected, setSelected] = useState<string | null>(null);
  const [moved, setMoved] = useState<Record<string, { x: number; y: number }>>({});
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [zonesOpen, setZonesOpen] = useState(false);
  const movedRef = useRef(moved);
  useEffect(() => { movedRef.current = moved; }, [moved]);

  const { tables, zones } = data;
  const plan = tables.map((t) => toPlan(t, zones, moved[t.id]));
  const unplaced = tables.filter((t) => t.posX == null && !moved[t.id]);
  const sel = tables.find((t) => t.id === selected) ?? null;

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) toast("ok", ok); router.refresh(); return true; } catch (e) { toast("err", (e as Error).message); return false; }
  };

  const saveLayout = async () => {
    const m = movedRef.current;
    if (Object.keys(m).length === 0) return;
    setSaving("saving");
    try {
      await api("/api/v1/tables/layout", { method: "PUT", json: { tables: Object.entries(m).map(([id, p]) => ({ id, posX: p.x, posY: p.y })) } });
      setSaving("saved");
      router.refresh();
      setTimeout(() => { setMoved({}); }, 400);
      setTimeout(() => setSaving("idle"), 2000);
    } catch (e) { setSaving("idle"); toast("err", (e as Error).message); }
  };

  const place = (t: T, x = 50, y = 50) => { setMoved((m) => ({ ...m, [t.id]: { x, y } })); setSelected(t.id); setTimeout(saveLayout, 50); };
  const autoArrange = () => {
    const per = 5;
    const next: typeof moved = {};
    tables.forEach((t, i) => { next[t.id] = { x: Math.min(95, 14 + (i % per) * 18), y: Math.min(88, 24 + Math.floor(i / per) * 24) }; });
    setMoved(next);
    setTimeout(saveLayout, 50);
  };

  return (
    <div>
      <PageHeader
        title="Tables & QR"
        sub={`${tables.length} table${tables.length === 1 ? "" : "s"} · ${tables.reduce((n, t) => n + t.capacity, 0)} seats`}
        actions={
          <>
            <Segmented value={view} onChange={setView} options={[{ value: "plan", label: <span className="flex items-center gap-1.5"><LayoutGrid className="size-4" /> Floor plan</span> }, { value: "list", label: <span className="flex items-center gap-1.5"><List className="size-4" /> List</span> }]} />
            <Button variant="outline" onClick={() => setZonesOpen(true)}>Zones</Button>
            <Link href="/dashboard/tables/qr" className={buttonVariants({ variant: "outline" })}><Printer /> Print QR codes</Link>
            <Button onClick={() => setBulkOpen(true)}><Plus /> Add tables</Button>
          </>
        }
      />

      {tables.length === 0 ? (
        <Empty icon={<QrCode className="size-6" />} title="No tables yet" sub="Tell us how many tables you have. We'll number them, lay them out on a floor plan and make a QR code for each one."
          action={<Button onClick={() => setBulkOpen(true)}><Plus /> Add your tables</Button>} />
      ) : view === "plan" ? (
        <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
          <div>
            <FloorPlan tables={plan} mode="edit" selectedId={selected} onSelect={setSelected}
              onMove={(id, x, y) => setMoved((m) => ({ ...m, [id]: { x, y } }))} onMoveEnd={saveLayout} hint="Place your tables from the tray below." />
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              <span>Drag tables to match your café. Changes save automatically.</span>
              <span className={cn("ml-auto inline-flex items-center gap-1.5 font-semibold", saving === "saved" ? "text-success" : "")}>
                {saving === "saving" && <><Loader2 className="size-3.5 animate-spin" /> Saving…</>}
                {saving === "saved" && <><Check className="size-3.5" /> Layout saved</>}
              </span>
              <Button size="sm" variant="ghost" onClick={autoArrange}><Wand2 /> Auto-arrange</Button>
            </div>
            {unplaced.length > 0 && (
              <div className="mt-3 rounded-xl border border-dashed border-cherry-300 bg-cherry-50/50 p-4">
                <p className="mb-2 text-sm font-semibold text-cherry-800">Not on the floor plan yet</p>
                <div className="flex flex-wrap gap-2">
                  {unplaced.map((t) => <Button key={t.id} size="sm" variant="outline" onClick={() => place(t)}>Place {tableName(t)}</Button>)}
                </div>
              </div>
            )}
          </div>
          <aside>{sel ? <Inspector key={`${sel.id}-${sel.number}-${sel.capacity}-${sel.shape}-${sel.rotation}-${sel.zoneId}-${sel.label}`} t={sel} zones={zones} run={run}
            onUnplace={async () => { await run(() => api("/api/v1/tables/layout", { method: "PUT", json: { tables: [{ id: sel.id, posX: null, posY: null }] } })); setMoved((m) => { const n = { ...m }; delete n[sel.id]; return n; }); }}
            onDeleted={() => setSelected(null)} />
            : <div className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground shadow-card"><LayoutGrid className="mx-auto mb-2 size-7 text-cream-400" />Select a table to rename it, change seats or shape, or get its QR code.</div>}
          </aside>
        </div>
      ) : (
        <ListView tables={tables} zones={zones} run={run} />
      )}

      <BulkModal open={bulkOpen} zones={zones} onClose={() => setBulkOpen(false)} onDone={() => router.refresh()} />
      <ZonesModal open={zonesOpen} zones={zones} onClose={() => setZonesOpen(false)} run={run} />
    </div>
  );
}

// ── Inspector ───────────────────────────────────────────────────────────────
function Inspector({ t, zones, run, onUnplace, onDeleted }: { t: T; zones: Data["zones"]; run: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>; onUnplace: () => void; onDeleted: () => void }) {
  const [number, setNumber] = useState(String(t.number));
  const [label, setLabel] = useState(t.label ?? "");
  const [rot, setRot] = useState(t.rotation);
  const patch = (json: object, ok?: string) => run(() => api(`/api/v1/tables/${t.id}`, { method: "PATCH", json }), ok);
  const [qrKey, setQrKey] = useState(0);

  return (
    <div className="space-y-4 rounded-xl border bg-card p-5 shadow-card">
      <div className="flex items-center justify-between">
        <h3 className="font-serif text-xl font-semibold">{tableName(t)}</h3>
        <button aria-label="Delete table" className="rounded-md p-1.5 text-ink-400 hover:bg-cherry-50 hover:text-destructive"
          onClick={async () => { if (confirm(`Delete ${tableName(t)}? Its QR code will stop working.`) && (await run(() => api(`/api/v1/tables/${t.id}`, { method: "DELETE" }), "Table deleted"))) onDeleted(); }}><Trash2 className="size-4" /></button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Number"><input className={inputCls} inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value.replace(/\D/g, ""))} onBlur={() => number && Number(number) !== t.number && patch({ number: Number(number) })} /></Field>
        <Field label="Name (optional)"><input className={inputCls} value={label} placeholder="Window" maxLength={30} onChange={(e) => setLabel(e.target.value)} onBlur={() => label !== (t.label ?? "") && patch({ label: label || null })} /></Field>
      </div>
      <div>
        <p className="mb-1.5 text-sm font-semibold">Seats</p>
        <div className="inline-flex items-center rounded-lg border">
          <button aria-label="Fewer seats" className="p-2.5 hover:bg-cream-200" onClick={() => t.capacity > 1 && patch({ capacity: t.capacity - 1 })}><Minus className="size-4" /></button>
          <span className="w-10 text-center font-semibold" aria-live="polite">{t.capacity}</span>
          <button aria-label="More seats" className="p-2.5 hover:bg-cream-200" onClick={() => t.capacity < 30 && patch({ capacity: t.capacity + 1 })}><Plus className="size-4" /></button>
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-sm font-semibold">Shape</p>
        <Segmented value={t.shape as "ROUND"} onChange={(v) => patch({ shape: v })} options={[{ value: "ROUND", label: "Round" }, { value: "SQUARE", label: "Square" }, { value: "RECT", label: "Long" }]} />
      </div>
      <Field label={`Rotation · ${rot}°`}>
        <input type="range" min={0} max={345} step={15} value={rot} className="w-full accent-cherry-600" onChange={(e) => setRot(Number(e.target.value))} onPointerUp={() => rot !== t.rotation && patch({ rotation: rot })} onKeyUp={() => rot !== t.rotation && patch({ rotation: rot })} />
      </Field>
      <Field label="Zone">
        <Select value={t.zoneId ?? ""} onChange={(e) => patch({ zoneId: e.target.value || null })}>
          <option value="">No zone</option>
          {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
        </Select>
      </Field>

      <div className="border-t pt-4">
        <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><QrCode className="size-4 text-cherry-600" /> QR code</p>
        <div className="flex items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img key={qrKey} src={`/api/v1/tables/${t.id}/qr?v=${qrKey}`} alt={`QR code for ${tableName(t)}`} className="size-24 rounded-lg border bg-white p-1" />
          <div className="flex flex-col gap-2">
            <a className={buttonVariants({ variant: "outline", size: "sm" })} href={`/api/v1/tables/${t.id}/qr?format=png&download=1`}><Download /> PNG</a>
            <a className={buttonVariants({ variant: "outline", size: "sm" })} href={`/t/${t.token}`} target="_blank" rel="noopener noreferrer">Test scan</a>
          </div>
        </div>
        <button className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-destructive"
          onClick={async () => { if (confirm("Make a new QR code? The one printed on the table will stop working.") && (await run(() => api(`/api/v1/tables/${t.id}/token`, { json: {} }), "New QR code created"))) setQrKey((k) => k + 1); }}>
          <RefreshCw className="size-3" /> Replace QR code
        </button>
      </div>
      <Button variant="ghost" size="sm" onClick={onUnplace}>Remove from floor plan</Button>
    </div>
  );
}

// ── List view ───────────────────────────────────────────────────────────────
function ListView({ tables, zones, run }: { tables: T[]; zones: Data["zones"]; run: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean> }) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card shadow-card">
      <table className="w-full text-sm">
        <thead className="border-b bg-cream-100 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          <tr><th className="px-4 py-3">QR</th><th className="px-4 py-3">Table</th><th className="px-4 py-3">Seats</th><th className="px-4 py-3">Zone</th><th className="px-4 py-3">Floor plan</th><th className="px-4 py-3" /></tr>
        </thead>
        <tbody className="divide-y">
          {tables.map((t) => (
            <tr key={t.id}>
              <td className="px-4 py-2">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={`/api/v1/tables/${t.id}/qr`} alt="" loading="lazy" className="size-14 rounded border bg-white" /></td>
              <td className="px-4 py-2 font-semibold">{tableName(t)}</td>
              <td className="px-4 py-2">{t.capacity}</td>
              <td className="px-4 py-2">{zones.find((z) => z.id === t.zoneId)?.name ?? "—"}</td>
              <td className="px-4 py-2">{t.posX == null ? <span className="text-gold-600">Not placed</span> : "Placed"}</td>
              <td className="px-4 py-2 text-right whitespace-nowrap">
                <a className={buttonVariants({ variant: "ghost", size: "sm" })} href={`/api/v1/tables/${t.id}/qr?format=png&download=1`}><Download /> PNG</a>
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => confirm(`Delete ${tableName(t)}?`) && run(() => api(`/api/v1/tables/${t.id}`, { method: "DELETE" }), "Table deleted")}><Trash2 /></Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Add tables ──────────────────────────────────────────────────────────────
function BulkModal({ open, zones, onClose, onDone }: { open: boolean; zones: Data["zones"]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [count, setCount] = useState("6");
  const [seats, setSeats] = useState("4");
  const [shape, setShape] = useState<"ROUND" | "SQUARE" | "RECT">("SQUARE");
  const [zoneId, setZoneId] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const r = await api<{ from: number; to: number; created: number }>("/api/v1/tables/bulk", { json: { count: Number(count), capacity: Number(seats), shape, zoneId: zoneId || null } });
      toast("ok", r.created === 1 ? `Table ${r.from} added` : `Tables ${r.from}–${r.to} added`);
      onDone(); onClose();
    } catch (e) { toast("err", (e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Add tables">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <Field label="How many tables?"><input className={inputCls} inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ""))} autoFocus /></Field>
          <Field label="Seats each"><input className={inputCls} inputMode="numeric" value={seats} onChange={(e) => setSeats(e.target.value.replace(/\D/g, ""))} /></Field>
        </div>
        <div>
          <p className="mb-1.5 text-sm font-semibold">Shape</p>
          <Segmented value={shape} onChange={setShape} options={[{ value: "ROUND", label: "Round" }, { value: "SQUARE", label: "Square" }, { value: "RECT", label: "Long" }]} />
        </div>
        {zones.length > 0 && (
          <Field label="Zone"><Select value={zoneId} onChange={(e) => setZoneId(e.target.value)}><option value="">No zone</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</Select></Field>
        )}
        <p className="text-sm text-muted-foreground">Tables are numbered after your existing ones and placed on the floor plan automatically. You can drag them afterwards.</p>
        <div className="flex justify-end"><Button onClick={go} disabled={busy || !Number(count) || !Number(seats)}>{busy ? "Adding…" : `Add ${Number(count) || 0} table${Number(count) === 1 ? "" : "s"}`}</Button></div>
      </div>
    </Modal>
  );
}

// ── Zones ───────────────────────────────────────────────────────────────────
function ZonesModal({ open, zones, onClose, run }: { open: boolean; zones: Data["zones"]; onClose: () => void; run: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean> }) {
  const [name, setName] = useState("");
  return (
    <Modal open={open} onClose={onClose} title="Zones">
      <p className="mb-4 text-sm text-muted-foreground">Group tables by area — “AC hall”, “Garden”, “Terrace” — so staff and guests know where to look.</p>
      <ul className="mb-4 space-y-2">
        {zones.map((z) => (
          <li key={z.id} className="flex items-center gap-2">
            <input defaultValue={z.name} className={inputCls} aria-label={`Rename ${z.name}`} onBlur={(e) => e.target.value.trim() && e.target.value !== z.name && run(() => api(`/api/v1/zones/${z.id}`, { method: "PATCH", json: { name: e.target.value } }), "Zone renamed")} />
            <Button variant="ghost" size="sm" className="text-destructive" aria-label={`Delete ${z.name}`} onClick={() => confirm(`Delete zone “${z.name}”? Its tables stay, just without a zone.`) && run(() => api(`/api/v1/zones/${z.id}`, { method: "DELETE" }), "Zone deleted")}><Trash2 /></Button>
          </li>
        ))}
        {zones.length === 0 && <li className="rounded-lg border border-dashed px-4 py-5 text-center text-sm text-muted-foreground">No zones yet.</li>}
      </ul>
      <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (name.trim() && (await run(() => api("/api/v1/zones", { json: { name } }), "Zone added"))) setName(""); }}>
        <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="New zone, e.g. Garden" maxLength={40} />
        <Button type="submit" disabled={!name.trim()}>Add</Button>
      </form>
    </Modal>
  );
}
