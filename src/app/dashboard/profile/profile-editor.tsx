"use client";

import { ImagePlus, Loader2, LocateFixed, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Field, ImageUpload, inputCls, PageHeader, Select, Switch, ToastProvider, useToast } from "@/components/ui/kit";
import { api, uploadImage } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { getProfile, listPhotos } from "@/server/owner/profile";

type Profile = Awaited<ReturnType<typeof getProfile>>;
type Photos = Awaited<ReturnType<typeof listPhotos>>;
type Hours = Record<string, { closed: boolean; open: string; close: string }>;
const DAYS = [["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"], ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"]] as const;
const CUISINES = ["South Indian", "North Indian", "Chinese", "Tiffin", "Coffee & Tea", "Bakery", "Juices & Shakes", "Fast Food", "Ice Cream", "Biryani", "Chaats", "Continental"];

export function ProfileEditor(props: { profile: Profile; photos: Photos }) {
  return (
    <ToastProvider>
      <Inner {...props} />
    </ToastProvider>
  );
}

function Card({ title, sub, save, busy, dirty, children }: { title: string; sub?: string; save: () => void; busy: boolean; dirty: boolean; children: ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-6 shadow-card">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="font-serif text-xl font-semibold">{title}</h2>{sub && <p className="text-sm text-muted-foreground">{sub}</p>}</div>
        <Button size="sm" onClick={save} disabled={busy || !dirty}>{busy ? <><Loader2 className="animate-spin" /> Saving</> : dirty ? "Save changes" : "Saved"}</Button>
      </div>
      {children}
    </section>
  );
}

/** Each card edits its own slice and saves independently. */
function useSection<T extends object>(initial: T, toPayload: (v: T) => object) {
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState(initial);
  const [base, setBase] = useState(JSON.stringify(initial));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api("/api/v1/cafe", { method: "PATCH", json: toPayload(v) }); setBase(JSON.stringify(v)); toast("ok", "Saved"); router.refresh(); }
    catch (e) { toast("err", (e as Error).message); } finally { setBusy(false); }
  };
  return { v, set: <K extends keyof T>(k: K, val: T[K]) => setV((s) => ({ ...s, [k]: val })), save, busy, dirty: JSON.stringify(v) !== base };
}

function Inner({ profile: p, photos }: { profile: Profile; photos: Photos }) {
  const social = (p.social ?? {}) as { instagram?: string; facebook?: string; website?: string };
  const basics = useSection({ name: p.name, tagline: p.tagline ?? "", cuisines: p.cuisines, logoKey: p.logo ? p.logo.replace("/api/files/", "") : null as string | null, coverKey: p.cover ? p.cover.replace("/api/files/", "") : null as string | null },
    (v) => ({ name: v.name, tagline: v.tagline || null, cuisines: v.cuisines, ...(v.logoKey ? { logoKey: v.logoKey } : {}), coverKey: v.coverKey }));
  const contact = useSection({ phones: p.phones.map((x) => x.replace("+91", "")), instagram: social.instagram ?? "", facebook: social.facebook ?? "", website: social.website ?? "" },
    (v) => ({ phones: v.phones.filter(Boolean), social: { instagram: v.instagram, facebook: v.facebook, website: v.website } }));
  const place = useSection({ addressLine: p.addressLine ?? "", locality: p.locality ?? "", landmark: p.landmark ?? "", latitude: p.latitude != null ? String(p.latitude) : "", longitude: p.longitude != null ? String(p.longitude) : "" },
    (v) => ({ addressLine: v.addressLine, locality: v.locality, landmark: v.landmark || null, latitude: v.latitude ? Number(v.latitude) : null, longitude: v.longitude ? Number(v.longitude) : null }));
  const hours = useSection({ hours: p.openingHours as Hours }, (v) => ({ openingHours: v.hours }));
  const res = useSection({ ...p.reservations }, (v) => ({ reservations: v }));
  const biz = useSection({ gstInclusive: p.gstInclusive, serviceChargePct: String(p.serviceChargePct), orderingEnabled: p.orderingEnabled, autoAcceptOrders: p.autoAcceptOrders },
    (v) => ({ gstInclusive: v.gstInclusive, serviceChargePct: Number(v.serviceChargePct) || 0, orderingEnabled: v.orderingEnabled, autoAcceptOrders: v.autoAcceptOrders }));
  const toast = useToast();

  const locate = () => navigator.geolocation?.getCurrentPosition(
    (pos) => { place.set("latitude", pos.coords.latitude.toFixed(6)); place.set("longitude", pos.coords.longitude.toFixed(6)); },
    () => toast("err", "Couldn't get your location. Enter the coordinates by hand."),
  );
  const pin = place.v.latitude && place.v.longitude ? { lat: Number(place.v.latitude), lng: Number(place.v.longitude) } : null;

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader title="Café profile" sub="This is what guests see on your public page." />

      <Card title="Look & feel" sub="Logo, cover photo and the basics." {...basics}>
        <div className="grid gap-5 sm:grid-cols-[120px_1fr]">
          <div><p className="mb-1.5 text-sm font-semibold">Logo</p><ImageUpload kind="logo" rounded value={basics.v.logoKey} onChange={(k) => basics.set("logoKey", k)} label="Logo" className="w-28 [&>button]:size-28 [&>button]:min-h-0" /></div>
          <div><p className="mb-1.5 text-sm font-semibold">Cover photo</p><ImageUpload kind="cover" value={basics.v.coverKey} onChange={(k) => basics.set("coverKey", k)} label="Add a wide cover photo" className="[&>button]:h-28" /></div>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <Field label="Café name"><input className={inputCls} value={basics.v.name} onChange={(e) => basics.set("name", e.target.value)} /></Field>
          <Field label="Tagline"><input className={inputCls} value={basics.v.tagline} maxLength={120} onChange={(e) => basics.set("tagline", e.target.value)} placeholder="Filter kaapi & good company" /></Field>
        </div>
        <div className="mt-4">
          <p className="mb-1.5 text-sm font-semibold">Cuisines</p>
          <div className="flex flex-wrap gap-2">
            {CUISINES.map((c) => {
              const on = basics.v.cuisines.includes(c);
              return <button key={c} type="button" aria-pressed={on} onClick={() => basics.set("cuisines", on ? basics.v.cuisines.filter((x) => x !== c) : [...basics.v.cuisines, c].slice(0, 8))}
                className={cn("rounded-full border px-3.5 py-1.5 text-sm font-semibold", on ? "border-cherry-600 bg-cherry-600 text-white" : "bg-card hover:bg-cream-200")}>{c}</button>;
            })}
          </div>
        </div>
      </Card>

      <Gallery photos={photos} />

      <Card title="Opening hours" sub="Guests can only book tables inside these hours." {...hours}>
        <ul className="divide-y">
          {DAYS.map(([k, label]) => {
            const h = hours.v.hours[k];
            const up = (patch: Partial<typeof h>) => hours.set("hours", { ...hours.v.hours, [k]: { ...h, ...patch } });
            return (
              <li key={k} className="flex flex-wrap items-center gap-3 py-2.5">
                <span className="w-28 font-semibold">{label}</span>
                <Switch checked={!h.closed} onChange={(open) => up({ closed: !open })} label={`${label} open`} />
                {h.closed ? <span className="text-sm text-muted-foreground">Closed</span> : (
                  <span className="flex items-center gap-2 text-sm">
                    <input type="time" className={cn(inputCls, "w-32")} value={h.open} onChange={(e) => up({ open: e.target.value })} aria-label={`${label} opens`} /> to
                    <input type="time" className={cn(inputCls, "w-32")} value={h.close} onChange={(e) => up({ close: e.target.value })} aria-label={`${label} closes`} />
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        <Button size="sm" variant="ghost" className="mt-2" onClick={() => hours.set("hours", Object.fromEntries(DAYS.map(([k]) => [k, hours.v.hours.mon])) as Hours)}>Copy Monday to every day</Button>
      </Card>

      <Card title="Address & map pin" sub="Helps guests find you." {...place}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Address" className="sm:col-span-2"><input className={inputCls} value={place.v.addressLine} onChange={(e) => place.set("addressLine", e.target.value)} /></Field>
          <Field label="Area / locality"><input className={inputCls} value={place.v.locality} onChange={(e) => place.set("locality", e.target.value)} /></Field>
          <Field label="Landmark"><input className={inputCls} value={place.v.landmark} onChange={(e) => place.set("landmark", e.target.value)} placeholder="Opp. Bapuji Dental College" /></Field>
          <Field label="Latitude"><input className={inputCls} inputMode="decimal" value={place.v.latitude} onChange={(e) => place.set("latitude", e.target.value)} /></Field>
          <Field label="Longitude"><input className={inputCls} inputMode="decimal" value={place.v.longitude} onChange={(e) => place.set("longitude", e.target.value)} /></Field>
        </div>
        <Button size="sm" variant="outline" className="mt-3" onClick={locate}><LocateFixed /> Use my current location</Button>
        {pin && Number.isFinite(pin.lat) && Number.isFinite(pin.lng) && (
          <iframe title="Map preview" loading="lazy" className="mt-4 h-56 w-full rounded-lg border"
            src={`https://www.openstreetmap.org/export/embed.html?bbox=${pin.lng - 0.004}%2C${pin.lat - 0.003}%2C${pin.lng + 0.004}%2C${pin.lat + 0.003}&layer=mapnik&marker=${pin.lat}%2C${pin.lng}`} />
        )}
      </Card>

      <Card title="Contact & social" {...contact}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone number"><input className={inputCls} inputMode="tel" value={contact.v.phones[0] ?? ""} onChange={(e) => contact.set("phones", [e.target.value, ...contact.v.phones.slice(1)])} placeholder="98450 12345" /></Field>
          <Field label="Second number (optional)"><input className={inputCls} inputMode="tel" value={contact.v.phones[1] ?? ""} onChange={(e) => contact.set("phones", [contact.v.phones[0] ?? "", e.target.value])} /></Field>
          <Field label="Instagram"><input className={inputCls} value={contact.v.instagram} onChange={(e) => contact.set("instagram", e.target.value)} placeholder="@yourcafe" /></Field>
          <Field label="Website"><input className={inputCls} value={contact.v.website} onChange={(e) => contact.set("website", e.target.value)} placeholder="https://" /></Field>
        </div>
      </Card>

      <Card title="Table reservations" sub="Let guests book a table from your public page." {...res}>
        <div className="space-y-4">
          <label className="flex items-center justify-between gap-3 text-sm font-semibold"><span>Accept online reservations</span><Switch checked={res.v.enabled} onChange={(v) => res.set("enabled", v)} label="Accept online reservations" /></label>
          <label className="flex items-center justify-between gap-3 text-sm font-semibold"><span>Confirm bookings automatically<span className="block text-xs font-normal text-muted-foreground">Off = you accept or decline each request.</span></span><Switch checked={res.v.autoConfirm} onChange={(v) => res.set("autoConfirm", v)} label="Confirm bookings automatically" /></label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Table is held for"><Select value={res.v.durationMin} onChange={(e) => res.set("durationMin", Number(e.target.value))}>{[45, 60, 90, 120, 150, 180].map((m) => <option key={m} value={m}>{m} minutes</option>)}</Select></Field>
            <Field label="Book at least"><Select value={res.v.minLeadMin} onChange={(e) => res.set("minLeadMin", Number(e.target.value))}>{[[0, "any time ahead"], [30, "30 minutes ahead"], [60, "1 hour ahead"], [120, "2 hours ahead"], [1440, "1 day ahead"]].map(([m, l]) => <option key={m} value={m}>{l}</option>)}</Select></Field>
            <Field label="Book up to"><Select value={res.v.maxAdvanceDays} onChange={(e) => res.set("maxAdvanceDays", Number(e.target.value))}>{[3, 7, 14, 30, 60].map((d) => <option key={d} value={d}>{d} days ahead</option>)}</Select></Field>
            <Field label="Open bookings per phone"><Select value={res.v.maxPerPhone} onChange={(e) => res.set("maxPerPhone", Number(e.target.value))}>{[1, 2, 3, 5].map((d) => <option key={d} value={d}>{d}</option>)}</Select></Field>
          </div>
        </div>
      </Card>

      <Card title="Pricing & ordering" {...biz}>
        <div className="space-y-4">
          <label className="flex items-center justify-between gap-3 text-sm font-semibold"><span>Menu prices include GST</span><Switch checked={biz.v.gstInclusive} onChange={(v) => biz.set("gstInclusive", v)} label="Prices include GST" /></label>
          <label className="flex items-center justify-between gap-3 text-sm font-semibold"><span>Accept orders from tables<span className="block text-xs font-normal text-muted-foreground">Turn off to pause ordering (e.g. kitchen closed).</span></span><Switch checked={biz.v.orderingEnabled} onChange={(v) => biz.set("orderingEnabled", v)} label="Accept orders" /></label>
          <label className="flex items-center justify-between gap-3 text-sm font-semibold"><span>Send orders to the kitchen automatically<span className="block text-xs font-normal text-muted-foreground">Off = staff confirm each guest order before the kitchen sees it.</span></span><Switch checked={biz.v.autoAcceptOrders} onChange={(v) => biz.set("autoAcceptOrders", v)} label="Send orders to the kitchen automatically" /></label>
          <Field label="Service charge (%)" className="max-w-40"><input className={inputCls} inputMode="decimal" value={biz.v.serviceChargePct} onChange={(e) => biz.set("serviceChargePct", e.target.value.replace(/[^\d.]/g, ""))} /></Field>
        </div>
      </Card>
    </div>
  );
}

function Gallery({ photos }: { photos: Photos }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files).slice(0, 12 - photos.length)) await api("/api/v1/cafe/photos", { json: { key: await uploadImage("gallery", f) } });
      toast("ok", "Photos added");
      router.refresh();
    } catch (e) { toast("err", (e as Error).message); router.refresh(); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  };

  return (
    <section className="rounded-xl border bg-card p-6 shadow-card">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="font-serif text-xl font-semibold">Photo gallery</h2><p className="text-sm text-muted-foreground">Shown as an animated slideshow on your public page · {photos.length}/12</p></div>
        <Button size="sm" onClick={() => input.current?.click()} disabled={busy || photos.length >= 12}>{busy ? <><Loader2 className="animate-spin" /> Uploading</> : <><ImagePlus /> Add photos</>}</Button>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => add(e.target.files)} />
      </div>
      {photos.length === 0 ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">No photos yet. Great photos of your food and seating bring in guests.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((ph) => (
            <li key={ph.id} className="group relative overflow-hidden rounded-xl border">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={ph.url} alt={ph.caption ?? ""} className="aspect-[4/3] w-full object-cover" />
              <input defaultValue={ph.caption ?? ""} placeholder="Add a caption" maxLength={100} aria-label="Photo caption"
                onBlur={(e) => e.target.value !== (ph.caption ?? "") && api(`/api/v1/cafe/photos/${ph.id}`, { method: "PATCH", json: { caption: e.target.value || null } }).then(() => router.refresh()).catch((er) => toast("err", er.message))}
                className="w-full border-t bg-card px-3 py-2 text-sm outline-none focus:bg-cherry-50" />
              <button aria-label="Delete photo" className="absolute top-2 right-2 rounded-full bg-ink-900/70 p-1.5 text-white opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
                onClick={() => confirm("Remove this photo?") && api(`/api/v1/cafe/photos/${ph.id}`, { method: "DELETE" }).then(() => router.refresh()).catch((er) => toast("err", er.message))}><Trash2 className="size-4" /></button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
