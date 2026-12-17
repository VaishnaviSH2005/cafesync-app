/**
 * Reservation rules as pure functions (no DB, no clock), so they can be tested exhaustively.
 * All café times are Indian Standard Time (UTC+05:30, no daylight saving); storage is UTC.
 */
import type { ReservationStatus } from "@/generated/prisma/enums";

export const IST_OFFSET_MIN = 330;
export const SLOT_MINUTES = 15;

export interface ReservationSettings {
  enabled: boolean;
  /** How long a booking holds the table. */
  durationMin: number;
  /** Earliest a guest can book ahead of now. */
  minLeadMin: number;
  maxAdvanceDays: number;
  /** true = bookings are confirmed instantly; false = the café must accept each one. */
  autoConfirm: boolean;
  maxPerPhone: number;
}

export const DEFAULT_RESERVATION_SETTINGS: ReservationSettings = {
  enabled: true, durationMin: 90, minLeadMin: 30, maxAdvanceDays: 14, autoConfirm: false, maxPerPhone: 3,
};

export function reservationSettings(raw: unknown): ReservationSettings {
  const r = ((raw as { reservations?: Partial<ReservationSettings> } | null)?.reservations ?? {}) as Partial<ReservationSettings>;
  const n = (v: unknown, d: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
  const d = DEFAULT_RESERVATION_SETTINGS;
  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : d.enabled,
    durationMin: n(r.durationMin, d.durationMin, 30, 240),
    minLeadMin: n(r.minLeadMin, d.minLeadMin, 0, 24 * 60),
    maxAdvanceDays: n(r.maxAdvanceDays, d.maxAdvanceDays, 1, 90),
    autoConfirm: typeof r.autoConfirm === "boolean" ? r.autoConfirm : d.autoConfirm,
    maxPerPhone: n(r.maxPerPhone, d.maxPerPhone, 1, 10),
  };
}

/** "2026-12-07" + "19:30" (IST) → the UTC instant. Returns null for impossible dates/times. */
export function istToDate(date: string, time: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!m || !t) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const utc = Date.UTC(y, mo - 1, d, Number(t[1]), Number(t[2])) - IST_OFFSET_MIN * 60_000;
  const back = new Date(utc + IST_OFFSET_MIN * 60_000);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null; // e.g. 31 Feb
  return new Date(utc);
}

/** UTC instant → IST calendar parts. */
export function istParts(d: Date) {
  const s = new Date(d.getTime() + IST_OFFSET_MIN * 60_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${s.getUTCFullYear()}-${pad(s.getUTCMonth() + 1)}-${pad(s.getUTCDate())}`,
    time: `${pad(s.getUTCHours())}:${pad(s.getUTCMinutes())}`,
    weekday: (["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const)[s.getUTCDay()],
    minutes: s.getUTCHours() * 60 + s.getUTCMinutes(),
  };
}

export const todayIST = (now = new Date()) => istParts(now).date;

/** Start and end (UTC) of an IST calendar day. */
export function istDayRange(date: string): { from: Date; to: Date } | null {
  const from = istToDate(date, "00:00");
  return from ? { from, to: new Date(from.getTime() + 24 * 3600_000) } : null;
}

type Hours = Record<string, { open: string; close: string; closed: boolean } | undefined>;
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export type SlotProblem = "past" | "too_soon" | "too_far" | "off_grid" | "closed" | "after_hours" | "disabled";

const MESSAGES: Record<SlotProblem, string> = {
  disabled: "This café isn't taking online reservations right now.",
  past: "That time has already passed.",
  too_soon: "Please book a little further ahead.",
  too_far: "That's further ahead than this café accepts bookings.",
  off_grid: "Pick a time on the quarter hour.",
  closed: "The café is closed that day.",
  after_hours: "The café isn't open at that time.",
};
export const slotMessage = (p: SlotProblem) => MESSAGES[p];

/** Is `startsAt` a bookable time for this café? Returns the problem, or null when fine. */
export function checkSlot(opts: { startsAt: Date; hours: Hours; settings: ReservationSettings; now?: Date }): SlotProblem | null {
  const { startsAt, hours, settings } = opts;
  const now = opts.now ?? new Date();
  if (!settings.enabled) return "disabled";
  if (startsAt.getTime() <= now.getTime()) return "past";
  if (startsAt.getTime() < now.getTime() + settings.minLeadMin * 60_000) return "too_soon";
  if (startsAt.getTime() > now.getTime() + settings.maxAdvanceDays * 86_400_000) return "too_far";
  const p = istParts(startsAt);
  if (p.minutes % SLOT_MINUTES !== 0) return "off_grid";

  const today = hours[p.weekday];
  const prevDay = hours[istParts(new Date(startsAt.getTime() - 86_400_000)).weekday];
  const fits = (h: { open: string; close: string; closed: boolean } | undefined, offset: number) => {
    if (!h || h.closed) return false;
    const open = toMin(h.open) + offset, close0 = toMin(h.close);
    const close = (close0 <= toMin(h.open) ? close0 + 1440 : close0) + offset; // closes after midnight
    // The guest must be able to sit for at least 45 minutes before closing.
    return p.minutes >= open && p.minutes + 45 <= close;
  };
  if (fits(today, 0) || fits(prevDay, -1440)) return null;
  return !today || today.closed ? "closed" : "after_hours";
}

// ── Status machine ──────────────────────────────────────────────────────────
export type ReservationAction = "confirm" | "decline" | "cancel" | "seat" | "complete" | "no_show";

export const RESERVATION_TRANSITIONS: Record<ReservationAction, { from: ReservationStatus[]; to: ReservationStatus; needsReason?: boolean }> = {
  confirm: { from: ["PENDING"], to: "CONFIRMED" },
  decline: { from: ["PENDING"], to: "DECLINED", needsReason: true },
  cancel: { from: ["PENDING", "CONFIRMED"], to: "CANCELLED" },
  seat: { from: ["CONFIRMED"], to: "SEATED" },
  complete: { from: ["SEATED"], to: "COMPLETED" },
  no_show: { from: ["CONFIRMED"], to: "NO_SHOW" },
};

export const availableReservationActions = (status: ReservationStatus): ReservationAction[] =>
  (Object.keys(RESERVATION_TRANSITIONS) as ReservationAction[]).filter((a) => RESERVATION_TRANSITIONS[a].from.includes(status));

/** Statuses that hold a table (kept in sync with the database exclusion constraint). */
export const HOLDING_STATUSES: ReservationStatus[] = ["PENDING", "CONFIRMED", "SEATED"];
