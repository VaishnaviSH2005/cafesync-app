"use client";

import { AnimatePresence, motion, useScroll, useTransform } from "framer-motion";
import { CalendarPlus, Check, ChevronLeft, ChevronRight, Clock, AtSign, ExternalLink, Loader2, MapPin, Minus, Phone, Plus, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Brand } from "@/components/brand";
import { GuestControls, GuestShell, useT } from "@/components/guest";
import { FloorPlan, tableName, type PlanTable } from "@/components/floor-plan";
import { MenuView } from "@/components/menu-view";
import { Button } from "@/components/ui/button";
import { Field, inputCls, Modal, Textarea } from "@/components/ui/kit";
import { api, ApiClientError } from "@/lib/api-client";
import { istParts } from "@/lib/reservation-rules";
import { cn } from "@/lib/utils";
import type { publicCafePage } from "@/server/platform/public-cafe";

type Data = NonNullable<Awaited<ReturnType<typeof publicCafePage>>>;
type Hours = Record<string, { closed: boolean; open: string; close: string }>;
const DAY_ORDER = [["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"], ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"]] as const;

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fmt12 = (t: string) => { const h = Number(t.slice(0, 2)); return `${h % 12 || 12}:${t.slice(3, 5)} ${h < 12 ? "AM" : "PM"}`; };
const weekdayOf = (date: string) => (["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const)[new Date(`${date}T12:00:00Z`).getUTCDay()];

function isOpenNow(hours: Hours, now = new Date()) {
  const p = istParts(now);
  const h = hours[p.weekday];
  if (!h || h.closed) return false;
  const open = toMin(h.open), close = toMin(h.close);
  return close > open ? p.minutes >= open && p.minutes < close : p.minutes >= open || p.minutes < close;
}

/** Bookable start times for a date: every 30 min from opening until 45 min before closing. */
function slotsFor(hours: Hours, date: string): string[] {
  const h = hours[weekdayOf(date)];
  if (!h || h.closed) return [];
  const open = toMin(h.open);
  let close = toMin(h.close);
  if (close <= open) close += 1440;
  const out: string[] = [];
  for (let m = Math.ceil(open / 30) * 30; m + 45 <= close; m += 30) { const mm = m % 1440; out.push(`${String(Math.floor(mm / 60)).padStart(2, "0")}:${String(mm % 60).padStart(2, "0")}`); }
  return out;
}

export function PublicCafe({ data }: { data: Data }) {
  return <GuestShell accent={data.cafe.accent}><Page data={data} /></GuestShell>;
}

function Page({ data }: { data: Data }) {
  const { cafe } = data;
  const t = useT();
  const hours = cafe.openingHours as Hours;
  const heroRef = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: heroRef, offset: ["start start", "end start"] });
  const coverY = useTransform(scrollYProgress, [0, 1], ["0%", "25%"]);
  const [open, setOpen] = useState<boolean | null>(null);
  // Computed after mount so server and client markup match (opening status depends on the visitor's clock).
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setOpen(isOpenNow(hours)); }, [hours]);
  const social = cafe.social as { instagram?: string; website?: string };
  const mapsHref = cafe.latitude != null ? `https://www.google.com/maps/dir/?api=1&destination=${cafe.latitude},${cafe.longitude}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([cafe.name, cafe.addressLine, cafe.locality, cafe.city].filter(Boolean).join(" "))}`;

  return (
    <div className="min-h-screen bg-background pb-24 lg:pb-0">
      {/* ── Hero ───────────────────────────────────────────────────────────── */}
      <header ref={heroRef} className="relative isolate flex min-h-[62vh] items-end overflow-hidden bg-neutral-900">
        {cafe.cover ? (
          <motion.div style={{ y: coverY }} className="absolute inset-0 -z-10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={cafe.cover} alt="" className="size-full scale-110 object-cover" />
          </motion.div>
        ) : <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_30%_20%,#b02a44,#3f0a14_70%)]" />}
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/35 to-black/20" />
        <nav className="absolute inset-x-0 top-0 mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
          <Link href="/" aria-label="CafeOS home"><Brand light /></Link>
          <div className="flex items-center gap-2">
            <GuestControls />
            <a href="#reserve" className="hidden rounded-full bg-white px-4 py-2 text-sm font-semibold text-neutral-900 shadow sm:inline-block">{t("Reserve a table")}</a>
          </div>
        </nav>
        <div className="mx-auto w-full max-w-6xl px-5 pt-32 pb-10">
          <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: "easeOut" }} className="flex flex-wrap items-end gap-5">
            {cafe.logo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={cafe.logo} alt={`${cafe.name} logo`} className="size-24 rounded-2xl border-4 border-cream-50 bg-white object-cover shadow-xl sm:size-28" />
            )}
            <div className="min-w-0 flex-1 text-white">
              <div className="flex flex-wrap items-center gap-2">
                {open !== null && (
                  <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold tracking-wide uppercase", open ? "bg-green-500/90 text-white" : "bg-white/20 text-white backdrop-blur")}>
                    <span className={cn("size-1.5 rounded-full", open ? "animate-pulse bg-white" : "bg-cream-300")} />{t(open ? "Open now" : "Closed now")}
                  </span>
                )}
                {cafe.cuisines.slice(0, 3).map((c) => <span key={c} className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold backdrop-blur">{c}</span>)}
              </div>
              <h1 className="mt-3 font-serif text-4xl leading-tight font-semibold sm:text-6xl">{cafe.name}</h1>
              {cafe.tagline && <p className="mt-2 max-w-2xl text-lg text-white/85">{cafe.tagline}</p>}
              <p className="mt-3 flex items-center gap-1.5 text-sm text-white/75"><MapPin className="size-4" /> {cafe.locality}, {cafe.city}</p>
            </div>
          </motion.div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-16 px-5 py-12">
        {data.photos.length > 0 && <Slideshow photos={data.photos} />}

        {/* ── Reserve ─────────────────────────────────────────────────────── */}
        <section id="reserve" className="scroll-mt-6">
          <SectionHead eyebrow={t("Reserve")} title={t("Pick your table")} sub={t("Choose when you're coming, then tap any free table on the floor plan.")} />
          {data.reservations.enabled && data.tables.length > 0 ? <Reserve data={data} hours={hours} /> : (
            <p className="rounded-xl border border-dashed py-10 text-center text-muted-foreground">
              {data.reservations.enabled ? "This café hasn't set up its tables yet." : "Online reservations are paused. Please call the café to book."}
              {cafe.phones[0] && <a href={`tel:${cafe.phones[0]}`} className="mt-2 block font-semibold text-primary">{cafe.phones[0]}</a>}
            </p>
          )}
        </section>

        {/* ── Menu ────────────────────────────────────────────────────────── */}
        <section id="menu" className="scroll-mt-6">
          <SectionHead eyebrow={t("Menu")} title={t("What's cooking")} />
          <MenuView menu={data.menu} />
        </section>

        {/* ── Visit ───────────────────────────────────────────────────────── */}
        <section id="visit" className="scroll-mt-6">
          <SectionHead eyebrow={t("Visit")} title={t("Find us")} />
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border bg-card p-6 shadow-card">
              <h3 className="mb-3 flex items-center gap-2 font-serif text-xl font-semibold"><Clock className="size-5 text-cherry-600" /> {t("Opening hours")}</h3>
              <ul className="divide-y text-[15px]">
                {DAY_ORDER.map(([k, label]) => {
                  const h = hours[k];
                  const today = istParts(new Date()).weekday === k;
                  return (
                    <li key={k} className={cn("flex justify-between py-2", today && "font-bold text-cherry-700")}>
                      <span>{t(label)}{today && <span className="ml-2 rounded-full bg-cherry-50 px-2 py-0.5 text-[10px] tracking-wide uppercase">{t("Today")}</span>}</span>
                      <span>{!h || h.closed ? t("Closed") : `${fmt12(h.open)} – ${fmt12(h.close)}`}</span>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-5 space-y-2 border-t pt-4 text-[15px]">
                <p className="flex gap-2"><MapPin className="mt-0.5 size-4 shrink-0 text-cherry-600" /><span>{[cafe.addressLine, cafe.locality, cafe.landmark ? `near ${cafe.landmark}` : null, cafe.city].filter(Boolean).join(", ")}</span></p>
                {cafe.phones.map((p) => <a key={p} href={`tel:${p}`} className="flex items-center gap-2 font-semibold text-primary hover:underline"><Phone className="size-4" /> {p}</a>)}
                {social.instagram && <a href={`https://instagram.com/${social.instagram.replace("@", "")}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 font-semibold text-primary hover:underline"><AtSign className="size-4" /> {social.instagram}</a>}
                {social.website && <a href={social.website} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 font-semibold text-primary hover:underline"><ExternalLink className="size-4" /> Website</a>}
              </div>
            </div>
            <div className="overflow-hidden rounded-2xl border bg-card shadow-card">
              {cafe.latitude != null && cafe.longitude != null ? (
                <iframe title={`Map of ${cafe.name}`} loading="lazy" className="h-72 w-full lg:h-[calc(100%-56px)]"
                  src={`https://www.openstreetmap.org/export/embed.html?bbox=${cafe.longitude - 0.005}%2C${cafe.latitude - 0.0035}%2C${cafe.longitude + 0.005}%2C${cafe.latitude + 0.0035}&layer=mapnik&marker=${cafe.latitude}%2C${cafe.longitude}`} />
              ) : <div className="flex h-72 items-center justify-center bg-cream-200 text-muted-foreground lg:h-[calc(100%-56px)]">Map not available</div>}
              <a href={mapsHref} target="_blank" rel="noopener noreferrer" className="flex h-14 items-center justify-center gap-2 border-t text-sm font-semibold text-primary hover:bg-cherry-50"><MapPin className="size-4" /> {t("Get directions")}</a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t bg-card py-8 text-center text-sm text-muted-foreground">
        <p className="font-serif text-lg font-semibold text-ink-900">{cafe.name}</p>
        <p className="mt-1">Powered by <Link href="/" className="font-semibold text-primary hover:underline">CafeOS</Link></p>
      </footer>

      {data.reservations.enabled && data.tables.length > 0 && (
        <a href="#reserve" className="fixed inset-x-4 bottom-4 z-30 flex h-12 items-center justify-center gap-2 rounded-full bg-cherry-600 font-semibold text-white shadow-xl lg:hidden"><Users className="size-4" /> {t("Reserve a table")}</a>
      )}
    </div>
  );
}

function SectionHead({ eyebrow, title, sub }: { eyebrow: string; title: string; sub?: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="mb-6">
      <p className="text-xs font-bold tracking-[.25em] text-cherry-600 uppercase">{eyebrow}</p>
      <h2 className="mt-1 font-serif text-3xl font-semibold sm:text-4xl">{title}</h2>
      {sub && <p className="mt-1 text-muted-foreground">{sub}</p>}
    </motion.div>
  );
}

// ── Photo slideshow ─────────────────────────────────────────────────────────
function Slideshow({ photos }: { photos: Data["photos"] }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const n = photos.length;
  const go = useCallback((d: number) => setI((x) => (x + d + n) % n), [n]);
  useEffect(() => {
    if (paused || n < 2) return;
    const id = setInterval(() => go(1), 4800);
    return () => clearInterval(id);
  }, [paused, n, go]);

  return (
    <section aria-roledescription="carousel" aria-label="Photos of the café" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="relative aspect-[16/9] overflow-hidden rounded-3xl bg-ink-900 shadow-xl sm:aspect-[21/9]">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div key={i} className="absolute inset-0 cursor-grab active:cursor-grabbing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.8 }}
            drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={0.2} onDragEnd={(_, info) => { if (info.offset.x < -60) go(1); else if (info.offset.x > 60) go(-1); }}>
            <motion.img src={photos[i].url} alt={photos[i].caption ?? `Photo ${i + 1} of ${n}`} draggable={false} className="size-full object-cover"
              initial={{ scale: 1.12 }} animate={{ scale: 1 }} transition={{ duration: 6, ease: "easeOut" }} />
          </motion.div>
        </AnimatePresence>
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink-900/60 via-transparent to-transparent" />
        {photos[i].caption && <p className="absolute bottom-4 left-5 font-serif text-lg text-cream-50 drop-shadow sm:text-2xl">{photos[i].caption}</p>}
        {n > 1 && (
          <>
            <button aria-label="Previous photo" onClick={() => go(-1)} className="absolute top-1/2 left-3 -translate-y-1/2 rounded-full bg-cream-50/80 p-2 text-ink-900 backdrop-blur hover:bg-white"><ChevronLeft className="size-5" /></button>
            <button aria-label="Next photo" onClick={() => go(1)} className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full bg-cream-50/80 p-2 text-ink-900 backdrop-blur hover:bg-white"><ChevronRight className="size-5" /></button>
            <div className="absolute right-5 bottom-5 flex gap-1.5">
              {photos.map((_, k) => <button key={k} aria-label={`Show photo ${k + 1}`} aria-current={k === i} onClick={() => setI(k)} className={cn("h-1.5 rounded-full transition-all", k === i ? "w-6 bg-white" : "w-1.5 bg-white/50")} />)}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

// ── Reserve: choose a slot, then a table ────────────────────────────────────
function Reserve({ data, hours }: { data: Data; hours: Hours }) {
  const today = data.now.date;
  const maxDate = useMemo(() => new Date(new Date(`${today}T12:00:00Z`).getTime() + data.reservations.maxAdvanceDays * 86_400_000).toISOString().slice(0, 10), [today, data.reservations.maxAdvanceDays]);
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("");
  const [party, setParty] = useState(2);
  const [tables, setTables] = useState<Data["tables"]>(data.tables);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const slots = useMemo(() => slotsFor(hours, date), [hours, date]);
  const t = useT();

  // Default to the first sensible time whenever the day changes.
  // Slots inside the café's minimum lead time (e.g. "30 minutes ahead") can't be booked today.
  const earliest = date === today ? data.now.minutes + data.reservations.minLeadMin : 0;
  const tooSoon = (t: string) => toMin(t) < earliest;
  const effectiveTime = slots.includes(time) && !tooSoon(time) ? time : (slots.find((s) => !tooSoon(s)) ?? "");

  useEffect(() => {
    if (!effectiveTime) return;
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await fetch(`/api/public/cafes/${data.cafe.slug}?date=${date}&time=${effectiveTime}&party=${party}`, { signal: ctl.signal });
        if (r.ok) { const j = await r.json(); setTables(j.tables); setProblem(j.slot?.problem ?? null); }
      } catch { /* aborted or offline */ } finally { setLoading(false); }
    }, 250);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [data.cafe.slug, date, effectiveTime, party]);

  const plan: PlanTable[] = tables.map((t) => ({ ...t, shape: t.shape as PlanTable["shape"], state: problem ? "booked" : (t.state as PlanTable["state"]) }));
  const picked_ = tables.find((t) => t.id === picked) ?? null;
  const free = tables.filter((t) => t.state === "free").length;
  const closedDay = slots.length === 0;
  const noneLeft = !closedDay && !effectiveTime;
  const placed = tables.filter((t) => t.posX != null).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-4 rounded-2xl border bg-card p-4 shadow-card sm:p-5">
        <Field label={t("Date")} className="min-w-40 flex-1">
          <input type="date" className={inputCls} value={date} min={today} max={maxDate} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
        <Field label={t("Time")} className="min-w-36 flex-1">
          <select className={cn(inputCls, "bg-card")} value={effectiveTime} onChange={(e) => setTime(e.target.value)} disabled={closedDay}>
            {closedDay ? <option>Closed this day</option> : slots.map((s) => <option key={s} value={s} disabled={tooSoon(s)}>{fmt12(s)}</option>)}
          </select>
        </Field>
        <div>
          <p className="mb-1.5 text-sm font-semibold text-ink-700">{t("Guests")}</p>
          <div className="inline-flex h-11 items-center rounded-lg border bg-card">
            <button aria-label="Fewer guests" className="px-3 hover:bg-cream-200" onClick={() => setParty((p) => Math.max(1, p - 1))}><Minus className="size-4" /></button>
            <span className="w-8 text-center font-semibold" aria-live="polite">{party}</span>
            <button aria-label="More guests" className="px-3 hover:bg-cream-200" onClick={() => setParty((p) => Math.min(30, p + 1))}><Plus className="size-4" /></button>
          </div>
        </div>
        <p className="ml-auto flex items-center gap-2 text-sm font-semibold text-muted-foreground" aria-live="polite">
          {loading ? <Loader2 className="size-4 animate-spin" /> : null}
          {problem ? <span className="text-cherry-700">{problem}</span> : closedDay ? "Closed this day" : noneLeft ? "No more times today — pick another date" : `${free} of ${tables.length} tables free`}
        </p>
      </div>

      {placed > 0 ? (
        <>
          <FloorPlan tables={plan} mode="view" selectedId={picked} onSelect={(id) => !problem && setPicked(id)} className={cn(problem && "opacity-60 saturate-50")} />
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
            <Legend cls="border-cherry-700 bg-cream-50" label="Free" /><Legend cls="border-cream-400 bg-cream-300" label="Booked" /><Legend cls="border-cream-400 bg-cream-200" label="Too small for your group" />
            <span className="ml-auto hidden sm:inline">Hover over a table to see its name · tap to reserve</span>
          </div>
        </>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-3">
          {tables.map((t) => <li key={t.id}><button disabled={t.state !== "free" || !!problem} onClick={() => setPicked(t.id)} className="w-full rounded-xl border bg-card px-4 py-3 text-left font-semibold enabled:hover:border-cherry-400 disabled:opacity-50">{tableName(t)} <span className="text-sm font-normal text-muted-foreground">· seats {t.capacity}</span></button></li>)}
        </ul>
      )}

      <BookingModal key={picked ?? "none"} open={!!picked_} table={picked_} date={date} time={effectiveTime} party={party} slug={data.cafe.slug} cafeName={data.cafe.name} durationMin={data.reservations.durationMin} onClose={() => setPicked(null)} />
    </div>
  );
}

const Legend = ({ cls, label }: { cls: string; label: string }) => <span className="inline-flex items-center gap-2"><span className={cn("size-4 rounded border-2", cls)} />{label}</span>;

// ── Booking dialog: details → OTP → done ────────────────────────────────────
function BookingModal({ open, table, date, time, party, slug, cafeName, durationMin, onClose }: { open: boolean; table: Data["tables"][number] | null; date: string; time: string; party: number; slug: string; cafeName: string; durationMin: number; onClose: () => void }) {
  const [step, setStep] = useState<"details" | "code" | "done">("details");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<{ status: string; token: string; tableNumber: number } | null>(null);
  const t = useT();

  const phoneOk = phone.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "").length === 10;
  const prettyDate = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

  const sendCode = async () => {
    setBusy(true); setErr("");
    try { const r = await api<{ devCode?: string }>(`/api/public/cafes/${slug}/otp`, { json: { phone } }); setDevCode(r.devCode ?? null); setStep("code"); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const confirm = async () => {
    if (!table) return;
    setBusy(true); setErr("");
    try {
      const r = await api<{ status: string; token: string; tableNumber: number }>(`/api/public/cafes/${slug}/reservations`, { json: { tableId: table.id, guestName: name, guestPhone: phone, partySize: party, date, time, note: note || null, code } });
      setResult(r); setStep("done");
    } catch (e) { setErr((e as Error).message); if (e instanceof ApiClientError && e.status === 409) setStep("details"); } finally { setBusy(false); }
  };

  const ics = useMemo(() => {
    if (!result) return "";
    const s = new Date(`${date}T${time}:00+05:30`);
    const e = new Date(s.getTime() + durationMin * 60_000);
    const z = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    return `data:text/calendar;charset=utf-8,${encodeURIComponent(["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", `DTSTART:${z(s)}`, `DTEND:${z(e)}`, `SUMMARY:Table at ${cafeName}`, `DESCRIPTION:Table ${result.tableNumber} for ${party}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n"))}`;
  }, [result, date, time, durationMin, cafeName, party]);

  return (
    <Modal open={open} onClose={onClose} title={step === "done" ? (result?.status === "CONFIRMED" ? "You're booked!" : "Request sent") : `Reserve ${table ? tableName(table) : ""}`}>
      {table && step !== "done" && (
        <p className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-cherry-50 px-4 py-2.5 text-sm font-semibold text-cherry-900">
          <span>{prettyDate}, {fmt12(time)}</span><span>{party} guest{party === 1 ? "" : "s"}</span><span>{tableName(table)} · seats {table.capacity}</span>
        </p>
      )}
      {err && <p role="alert" className="mb-4 rounded-lg bg-cherry-50 px-4 py-2.5 text-sm font-medium text-cherry-800">{err}</p>}

      {step === "details" && (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); sendCode(); }}>
          <Field label={t("Your name")}><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" autoFocus /></Field>
          <Field label={t("Mobile number")} hint="We'll text a 6-digit code to confirm it's you. No account needed.">
            <div className="flex"><span className="inline-flex h-11 items-center rounded-l-lg border border-r-0 bg-cream-200 px-3 text-sm font-semibold">+91</span>
              <input className={cn(inputCls, "rounded-l-none")} inputMode="tel" autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98450 12345" /></div>
          </Field>
          <Field label="Anything we should know? (optional)"><Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Birthday, high chair, window seat…" /></Field>
          <Button type="submit" className="w-full" size="lg" disabled={busy || name.trim().length < 2 || !phoneOk}>{busy ? <Loader2 className="animate-spin" /> : null} {t("Send verification code")}</Button>
        </form>
      )}

      {step === "code" && (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); confirm(); }}>
          <p className="text-sm text-muted-foreground">We sent a code to <b className="text-foreground">+91 {phone}</b>.</p>
          {devCode && <p className="rounded-lg bg-gold-50 px-4 py-2 text-sm font-medium text-gold-600">Demo mode — your code is <b className="tracking-widest">{devCode}</b></p>}
          <Field label={t("6-digit code")}><input className={cn(inputCls, "text-center font-serif text-2xl tracking-[.5em]")} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus /></Field>
          <Button type="submit" className="w-full" size="lg" disabled={busy || code.length !== 6}>{busy ? <Loader2 className="animate-spin" /> : <Check />} {t("Confirm reservation")}</Button>
          <button type="button" className="w-full text-sm font-semibold text-muted-foreground hover:text-primary" onClick={() => { setStep("details"); setCode(""); setErr(""); }}>← Change details</button>
        </form>
      )}

      {step === "done" && result && (
        <div className="space-y-4 text-center">
          <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 300, damping: 14 }} className="mx-auto flex size-16 items-center justify-center rounded-full bg-green-100 text-green-700"><Check className="size-8" /></motion.div>
          <p className="font-serif text-2xl font-semibold">{result.status === "CONFIRMED" ? "Your table is confirmed" : "Request sent to the café"}</p>
          <p className="text-muted-foreground">{prettyDate}, {fmt12(time)} · Table {result.tableNumber} · {party} guest{party === 1 ? "" : "s"}<br />
            {result.status === "CONFIRMED" ? "We've texted you the details." : `${cafeName} will confirm by SMS shortly.`}</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            <a href={ics} download="reservation.ics" className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border px-5 text-sm font-semibold hover:bg-cream-200"><CalendarPlus className="size-4" /> Add to calendar</a>
            <Link href={`/r/${result.token}`} className="inline-flex h-11 items-center justify-center rounded-lg bg-cherry-600 px-5 text-sm font-semibold text-white hover:bg-cherry-700">Manage booking</Link>
          </div>
          <p className="text-xs text-muted-foreground">Save the “Manage booking” link — it&apos;s how you cancel or check your booking.</p>
        </div>
      )}
    </Modal>
  );
}
