"use client";

import { Copy, KeyRound, Loader2, Plus, Printer, Save, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Field, inputCls, Modal, PageHeader, Segmented, Select, Switch, ToastProvider, useToast } from "@/components/ui/kit";
import { UPI_ADDON } from "@/lib/addons";
import { api } from "@/lib/api-client";
import type { CafeSettings } from "@/lib/cafe-settings";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";
import { ScannerField } from "./scanner-field";

interface Settings {
  accentColor: string; gstInclusive: boolean; serviceChargePct: number; requirePhone: boolean; phoneAllowed: boolean; hoursOnly: boolean; minOrderPaise: number;
  geofence: CafeSettings["geofence"]; hasLocation: boolean; billing: CafeSettings["billing"]; upiAddon: boolean; happyHour: CafeSettings["happyHour"];
  razorpay: { keyId: string; hasSecret: boolean; hasWebhookSecret: boolean }; webhookUrl: string;
}
interface PrinterRow { id: string; name: string; kind: string; connection: string; purpose: string; isDefault: boolean; paired: boolean; lastSeenAt: string | null }
interface Coupon { id: string; code: string; type: "PERCENT" | "FLAT"; value: number; minOrderPaise: number; usedCount: number; usageLimit: number | null; validUntil: string | null; isActive: boolean }
interface Props { settings: Settings; printers: PrinterRow[]; coupons: Coupon[]; categories: { id: string; name: string }[]; canPayments: boolean }

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SWATCHES = ["#9B1B30", "#7A1424", "#1F5F4A", "#1E4E8C", "#8A4B12", "#4A2C6F", "#2A1A17"];

export function SettingsEditor(props: Props) {
  return <ToastProvider><Inner {...props} /></ToastProvider>;
}

function Card({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border bg-card p-5 shadow-card sm:p-6">
      <h2 className="font-serif text-xl font-semibold">{title}</h2>
      {sub && <p className="mt-0.5 text-sm text-muted-foreground">{sub}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm font-semibold">{label}{hint && <span className="block font-normal text-muted-foreground">{hint}</span>}</span>
      <Switch label={label} checked={checked} onChange={onChange} />
    </div>
  );
}

function useSave() {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const save = async (fn: () => Promise<unknown>, ok = "Saved") => {
    setBusy(true);
    try { await fn(); toast("ok", ok); router.refresh(); return true; }
    catch (e) { toast("err", (e as Error).message); return false; }
    finally { setBusy(false); }
  };
  return { busy, save };
}

const SaveButton = ({ busy, onClick }: { busy: boolean; onClick: () => void }) => (
  <Button onClick={onClick} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save</Button>
);

function Inner({ settings, printers, coupons, categories, canPayments }: Props) {
  return (
    <div>
      <PageHeader title="Settings" sub="Billing, payments, ordering rules, offers and printers." />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Billing s={settings} canPayments={canPayments} />
        <div className="space-y-5">
          <Rules s={settings} />
          <Branding s={settings} />
        </div>
        <HappyHourCard s={settings} categories={categories} />
        <Gateway s={settings} canPayments={canPayments} />
        <Printers printers={printers} />
        <Coupons coupons={coupons} />
      </div>
    </div>
  );
}

function Billing({ s, canPayments }: { s: Settings; canPayments: boolean }) {
  const { busy, save } = useSave();
  const [b, setB] = useState(s.billing);
  const [inclusive, setInclusive] = useState(s.gstInclusive);
  const [charge, setCharge] = useState(String(s.serviceChargePct));
  return (
    <Card title="Billing" sub="What appears on the bill and how tax is worked out.">
      <Field label="Menu prices"><Segmented value={inclusive ? "in" : "ex"} onChange={(v) => setInclusive(v === "in")} options={[{ value: "in", label: "Include GST" }, { value: "ex", label: "GST added on top" }]} /></Field>
      <Field label="Service charge %" hint="It is voluntary under Indian consumer rules — staff can remove it on any bill. Check with your accountant before charging it."><input className={inputCls} inputMode="decimal" value={charge} onChange={(e) => setCharge(e.target.value)} /></Field>
      {s.upiAddon ? (
        <>
          <Field label="UPI ID" hint={canPayments ? "Type your UPI ID, or upload your scanner below and we'll read the ID from it. Either one works. Bills show a QR with the exact amount, and money goes straight to you." : "Only the owner can change this."}><input className={inputCls} placeholder="yourcafe@okaxis" disabled={!canPayments} value={b.upiId} onChange={(e) => setB({ ...b, upiId: e.target.value })} /></Field>
          <ScannerField value={b.upiQrKey} disabled={!canPayments} onChange={(upiQrKey, upiId) => setB((now) => ({ ...now, upiQrKey, upiId: upiId ?? now.upiId }))} />
        </>
      ) : (
        <div className="rounded-xl border-2 border-dashed border-cream-400 bg-cream-100 p-4 text-sm">
          <p className="font-semibold">{UPI_ADDON.name} · {formatINR(UPI_ADDON.pricePaise)} / {UPI_ADDON.intervalDays} days</p>
          <p className="mt-1 text-muted-foreground">{UPI_ADDON.summary} {UPI_ADDON.note}</p>
          <p className="mt-1 text-muted-foreground">To switch it on, open a ticket under Account &amp; help or contact CafeOS.</p>
        </div>
      )}
      <Field label="Thank-you note"><input className={inputCls} maxLength={160} value={b.footerNote} onChange={(e) => setB({ ...b, footerNote: e.target.value })} /></Field>
      <Field label="Loyalty points per ₹100 spent" hint="0 turns loyalty off"><input className={inputCls} type="number" min={0} max={100} value={b.pointsPer100} onChange={(e) => setB({ ...b, pointsPer100: Number(e.target.value) || 0 })} /></Field>
      <Toggle label="Print the bill automatically when paid" checked={b.autoPrintBill} onChange={(v) => setB({ ...b, autoPrintBill: v })} />
      <Toggle label="Print kitchen tickets automatically" checked={b.autoPrintKot} onChange={(v) => setB({ ...b, autoPrintKot: v })} />
      <SaveButton busy={busy} onClick={() => save(() => api("/api/v1/settings", { method: "PATCH", json: { gstInclusive: inclusive, serviceChargePct: Number(charge) || 0, billing: canPayments ? b : { ...b, upiId: undefined, upiQrKey: undefined } } }))} />
    </Card>
  );
}

function Rules({ s }: { s: Settings }) {
  const { busy, save } = useSave();
  const [phone, setPhone] = useState(s.requirePhone);
  const [hours, setHours] = useState(s.hoursOnly);
  const [min, setMin] = useState(s.minOrderPaise ? String(s.minOrderPaise / 100) : "");
  const [geo, setGeo] = useState(s.geofence);
  return (
    <Card title="Ordering rules" sub="Protect the kitchen from prank or remote orders.">
      {s.phoneAllowed
        ? <Toggle label="Ask guests for their mobile number" hint="Guests must enter their number right after scanning the QR, before they can see the menu and order. They can't skip it. Numbers show on each order and under Guests → Customers." checked={phone} onChange={setPhone} />
        : <p className="rounded-lg bg-cream-200 px-3 py-2 text-sm"><b>Guests&apos; mobile number</b> isn&apos;t switched on for your café. Ask CafeOS to allow it.</p>}
      <Toggle label="Only accept table orders during opening hours" hint="Uses the hours on your Café profile" checked={hours} onChange={setHours} />
      <Field label="Minimum first order (₹)"><input className={inputCls} inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} placeholder="No minimum" /></Field>
      <Toggle label="Only accept orders from inside the café" hint={s.hasLocation ? "Guests are asked to share their location" : "Needs your map location (Café profile)"} checked={geo.enabled} onChange={(v) => setGeo({ ...geo, enabled: v })} />
      {geo.enabled && <Field label="Allowed distance (metres)"><input className={inputCls} type="number" min={50} max={5000} value={geo.radiusM} onChange={(e) => setGeo({ ...geo, radiusM: Number(e.target.value) || 300 })} /></Field>}
      <SaveButton busy={busy} onClick={() => save(() => api("/api/v1/settings", { method: "PATCH", json: { ...(s.phoneAllowed ? { requirePhone: phone } : {}), hoursOnly: hours, minOrderPaise: Math.round((Number(min) || 0) * 100), geofence: geo } }))} />
    </Card>
  );
}

function Branding({ s }: { s: Settings }) {
  const { busy, save } = useSave();
  const [colour, setColour] = useState(s.accentColor);
  return (
    <Card title="Your colour" sub="Used on the guest menu and the A4 bill.">
      <div className="flex flex-wrap items-center gap-2">
        {SWATCHES.map((c) => <button key={c} aria-label={`Colour ${c}`} aria-pressed={colour.toLowerCase() === c.toLowerCase()} onClick={() => setColour(c)} style={{ background: c }} className={cn("size-9 rounded-full border-2", colour.toLowerCase() === c.toLowerCase() ? "border-ink-900 ring-2 ring-cream-400" : "border-white")} />)}
        <input type="color" aria-label="Custom colour" value={colour} onChange={(e) => setColour(e.target.value)} className="h-9 w-12 cursor-pointer rounded border" />
      </div>
      <SaveButton busy={busy} onClick={() => save(() => api("/api/v1/settings", { method: "PATCH", json: { accentColor: colour } }))} />
    </Card>
  );
}

function HappyHourCard({ s, categories }: { s: Settings; categories: Props["categories"] }) {
  const { busy, save } = useSave();
  const [h, setH] = useState(s.happyHour);
  const flip = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const chip = (on: boolean) => cn("rounded-full border px-3 py-1.5 text-sm font-semibold", on ? "border-cherry-600 bg-cherry-600 text-white" : "hover:bg-cream-200");
  return (
    <Card title="Happy hour" sub="Prices drop automatically during the window, on the guest menu and at the counter.">
      <Toggle label="Happy hour is on" checked={h.enabled} onChange={(v) => setH({ ...h, enabled: v })} />
      <div className="grid grid-cols-3 gap-3">
        <Field label="From"><input type="time" className={inputCls} value={h.from} onChange={(e) => setH({ ...h, from: e.target.value })} /></Field>
        <Field label="To"><input type="time" className={inputCls} value={h.to} onChange={(e) => setH({ ...h, to: e.target.value })} /></Field>
        <Field label="% off"><input type="number" min={0} max={90} className={inputCls} value={h.percentOff} onChange={(e) => setH({ ...h, percentOff: Number(e.target.value) || 0 })} /></Field>
      </div>
      <div className="flex flex-wrap gap-2">{DAYS.map((d, i) => <button key={d} aria-pressed={h.days.includes(i)} className={chip(h.days.includes(i))} onClick={() => setH({ ...h, days: flip(h.days, i) })}>{d}</button>)}</div>
      <div>
        <p className="mb-2 text-sm font-semibold">Categories <span className="font-normal text-muted-foreground">(none selected = whole menu)</span></p>
        <div className="flex flex-wrap gap-2">{categories.map((c) => <button key={c.id} aria-pressed={h.categoryIds.includes(c.id)} className={chip(h.categoryIds.includes(c.id))} onClick={() => setH({ ...h, categoryIds: flip(h.categoryIds, c.id) })}>{c.name}</button>)}</div>
      </div>
      <SaveButton busy={busy} onClick={() => save(() => api("/api/v1/settings", { method: "PATCH", json: { happyHour: h } }))} />
    </Card>
  );
}

function Gateway({ s, canPayments }: { s: Settings; canPayments: boolean }) {
  const { busy, save } = useSave();
  const [keyId, setKeyId] = useState(s.razorpay.keyId);
  const [secret, setSecret] = useState("");
  const [hook, setHook] = useState("");
  return (
    <Card title="Online payments (Razorpay)" sub="Optional. Guests pay from their phone and the bill closes itself.">
      {!canPayments ? <p className="text-sm text-muted-foreground">Only the owner can manage payment keys.</p> : (
        <>
          <Field label="Key ID"><input className={inputCls} placeholder="rzp_test_…" value={keyId} onChange={(e) => setKeyId(e.target.value)} autoComplete="off" /></Field>
          <Field label="Key secret" hint={s.razorpay.hasSecret ? "Saved. Leave blank to keep it." : "Stored encrypted; never shown again."}><input className={inputCls} type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="new-password" /></Field>
          <Field label="Webhook secret" hint={s.razorpay.hasWebhookSecret ? "Saved. Leave blank to keep it." : undefined}><input className={inputCls} type="password" value={hook} onChange={(e) => setHook(e.target.value)} autoComplete="new-password" /></Field>
          <p className="rounded-lg bg-cream-200 px-3 py-2 text-xs break-all">In Razorpay → Webhooks, add <b>{s.webhookUrl}</b> for the event <b>payment.captured</b>.</p>
          <div className="flex gap-2">
            <SaveButton busy={busy} onClick={() => save(async () => { await api("/api/v1/settings", { method: "PATCH", json: { razorpay: { keyId, keySecret: secret || undefined, webhookSecret: hook || undefined } } }); setSecret(""); setHook(""); })} />
            {s.razorpay.hasSecret && <Button variant="outline" disabled={busy} onClick={() => save(async () => { await api("/api/v1/settings", { method: "PATCH", json: { razorpay: null } }); setKeyId(""); }, "Disconnected")}>Disconnect</Button>}
          </div>
        </>
      )}
    </Card>
  );
}

function Printers({ printers }: { printers: PrinterRow[] }) {
  const { busy, save } = useSave();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [token, setToken] = useState<{ name: string; token: string } | null>(null);
  const [form, setForm] = useState({ name: "", kind: "THERMAL_80", purpose: "BILL" });

  const pair = async (p: PrinterRow) => {
    await save(async () => { const r = await api<{ token: string }>(`/api/v1/printers/${p.id}/pair`, { method: "POST" }); setToken({ name: p.name, token: r.token }); }, "New pairing token created");
  };
  return (
    <Card title="Printers" sub="Thermal printers connect through the small print agent on your counter PC. Without it, bills print from the browser.">
      <ul className="divide-y">
        {printers.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-2 py-3">
            <Printer className="size-4 text-cherry-600" />
            <span className="min-w-0 flex-1 text-sm font-semibold">{p.name}<span className="block font-normal text-muted-foreground">{p.purpose === "BILL" ? "Bills" : "Kitchen tickets"} · {p.kind === "A4" ? "A4" : `${p.kind.slice(-2)} mm`} · {p.paired ? (p.lastSeenAt ? `agent seen ${new Date(p.lastSeenAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : "waiting for agent") : "browser printing"}</span></span>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => pair(p)}><KeyRound /> {p.paired ? "New token" : "Pair agent"}</Button>
            {p.paired && <Button size="sm" variant="outline" disabled={busy} onClick={() => save(() => api(`/api/v1/printers/${p.id}/test`, { method: "POST" }), "Test slip queued")}>Test print</Button>}
            <button aria-label={`Delete ${p.name}`} className="p-2 text-ink-400 hover:text-destructive" onClick={() => save(() => api(`/api/v1/printers/${p.id}`, { method: "DELETE" }), "Printer removed")}><Trash2 className="size-4" /></button>
          </li>
        ))}
        {printers.length === 0 && <li className="py-3 text-sm text-muted-foreground">No printers yet.</li>}
      </ul>
      <Button variant="outline" onClick={() => setAdding(true)}><Plus /> Add printer</Button>

      <Modal open={adding} onClose={() => setAdding(false)} title="Add printer">
        <div className="space-y-3">
          <Field label="Name"><input className={inputCls} value={form.name} maxLength={40} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Counter printer" /></Field>
          <Field label="Paper"><Select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}><option value="THERMAL_80">Thermal 80 mm</option><option value="THERMAL_58">Thermal 58 mm</option><option value="A4">A4 (browser only)</option></Select></Field>
          <Field label="Prints"><Select value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })}><option value="BILL">Bills</option><option value="KITCHEN">Kitchen tickets</option></Select></Field>
          <Button disabled={!form.name.trim() || busy} onClick={async () => { if (await save(() => api("/api/v1/printers", { json: { ...form, connection: "BROWSER" } }), "Printer added")) { setAdding(false); setForm({ ...form, name: "" }); } }}>Add</Button>
        </div>
      </Modal>
      <Modal open={!!token} onClose={() => setToken(null)} title={`Pairing token — ${token?.name ?? ""}`}>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">Paste this into the print agent&apos;s <code>config.json</code> on the counter PC (see print-agent/README.md). It is shown only once.</p>
          <p className="rounded-lg bg-cream-200 p-3 font-mono text-xs break-all">{token?.token}</p>
          <Button variant="outline" onClick={() => navigator.clipboard.writeText(token!.token).then(() => toast("ok", "Copied"))}><Copy /> Copy</Button>
        </div>
      </Modal>
    </Card>
  );
}

function Coupons({ coupons }: { coupons: Coupon[] }) {
  const { busy, save } = useSave();
  const [adding, setAdding] = useState(false);
  const blank = { code: "", type: "PERCENT" as "PERCENT" | "FLAT", value: "", min: "", until: "", limit: "" };
  const [f, setF] = useState(blank);
  const create = async () => {
    const ok = await save(() => api("/api/v1/coupons", {
      json: { code: f.code, type: f.type, value: Math.round(Number(f.value) * 100), minOrderPaise: Math.round((Number(f.min) || 0) * 100), validUntil: f.until || null, usageLimit: Number(f.limit) || null },
    }), "Coupon created");
    if (ok) { setAdding(false); setF(blank); }
  };
  return (
    <Card title="Coupons" sub="Codes the cashier can apply to a bill.">
      <ul className="divide-y">
        {coupons.map((c) => (
          <li key={c.id} className="flex items-center gap-3 py-2.5 text-sm">
            <span className="rounded-lg bg-gold-50 px-2.5 py-1 font-mono font-bold text-gold-600">{c.code}</span>
            <span className="min-w-0 flex-1">{c.type === "PERCENT" ? `${c.value / 100}% off` : `${formatINR(c.value)} off`}
              <span className="block text-muted-foreground">{c.minOrderPaise ? `over ${formatINR(c.minOrderPaise)} · ` : ""}used {c.usedCount}{c.usageLimit ? ` of ${c.usageLimit}` : ""}{c.validUntil ? ` · until ${new Date(new Date(c.validUntil).getTime() - 1).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}</span></span>
            <button aria-label={`Delete ${c.code}`} className="p-2 text-ink-400 hover:text-destructive" onClick={() => save(() => api(`/api/v1/coupons/${c.id}`, { method: "DELETE" }), "Coupon removed")}><Trash2 className="size-4" /></button>
          </li>
        ))}
        {coupons.length === 0 && <li className="py-3 text-sm text-muted-foreground">No coupons yet.</li>}
      </ul>
      <Button variant="outline" onClick={() => setAdding(true)}><Plus /> New coupon</Button>
      <Modal open={adding} onClose={() => setAdding(false)} title="New coupon">
        <div className="space-y-3">
          <Field label="Code"><input className={cn(inputCls, "uppercase")} value={f.code} maxLength={24} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="WELCOME10" /></Field>
          <div className="flex items-end gap-3">
            <Segmented value={f.type} onChange={(type) => setF({ ...f, type })} options={[{ value: "PERCENT", label: "% off" }, { value: "FLAT", label: "₹ off" }]} />
            <Field label="Value" className="flex-1"><input className={inputCls} inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Min bill ₹"><input className={inputCls} inputMode="decimal" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></Field>
            <Field label="Valid until"><input type="date" className={inputCls} value={f.until} onChange={(e) => setF({ ...f, until: e.target.value })} /></Field>
            <Field label="Max uses"><input className={inputCls} type="number" min={1} value={f.limit} onChange={(e) => setF({ ...f, limit: e.target.value })} /></Field>
          </div>
          <Button disabled={busy || !f.code.trim() || !Number(f.value)} onClick={create}>Create coupon</Button>
        </div>
      </Modal>
    </Card>
  );
}
