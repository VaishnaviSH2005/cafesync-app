/** Typed view of the free-form `Cafe.settings` JSON, with safe defaults for anything missing. */
import { istParts } from "@/lib/reservation-rules";

export interface HappyHour { enabled: boolean; days: number[]; from: string; to: string; percentOff: number; categoryIds: string[] }

export interface CafeSettings {
  orderingEnabled: boolean;
  autoAcceptOrders: boolean;
  requirePhone: boolean;
  /** Refuse table orders outside opening hours. */
  hoursOnly: boolean;
  minOrderPaise: number;
  geofence: { enabled: boolean; radiusM: number };
  billing: { upiId: string; upiQrKey: string; footerNote: string; autoPrintBill: boolean; autoPrintKot: boolean; pointsPer100: number };
  happyHour: HappyHour;
}

const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const str = (v: unknown, d: string) => (typeof v === "string" ? v : d);

export function cafeSettings(raw: unknown): CafeSettings {
  const s = obj(raw), g = obj(s.geofence), b = obj(s.billing), h = obj(s.happyHour);
  return {
    orderingEnabled: bool(s.orderingEnabled, true),
    autoAcceptOrders: bool(s.autoAcceptOrders, true),
    requirePhone: bool(s.requirePhone, false),
    hoursOnly: bool(s.hoursOnly, false),
    minOrderPaise: Math.max(0, num(s.minOrderPaise, 0)),
    geofence: { enabled: bool(g.enabled, false), radiusM: Math.min(5000, Math.max(50, num(g.radiusM, 300))) },
    billing: {
      upiId: str(b.upiId, ""),
      upiQrKey: str(b.upiQrKey, ""),
      footerNote: str(b.footerNote, "Thank you! Please visit again."),
      autoPrintBill: bool(b.autoPrintBill, true),
      autoPrintKot: bool(b.autoPrintKot, true),
      pointsPer100: Math.max(0, num(b.pointsPer100, 0)),
    },
    happyHour: {
      enabled: bool(h.enabled, false),
      days: Array.isArray(h.days) ? h.days.filter((d): d is number => typeof d === "number") : [0, 1, 2, 3, 4, 5, 6],
      from: str(h.from, "16:00"),
      to: str(h.to, "18:00"),
      percentOff: Math.min(90, Math.max(0, num(h.percentOff, 0))),
      categoryIds: Array.isArray(h.categoryIds) ? h.categoryIds.filter((d): d is string => typeof d === "string") : [],
    },
  };
}

const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const DAY = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export interface Schedule { from: string; to: string; days: number[] }

/** Is `now` (shown in IST) inside the daily window? A window may cross midnight (22:00 → 02:00). */
export function inWindow(s: Schedule, now = new Date()): boolean {
  const p = istParts(now);
  const day = DAY.indexOf(p.weekday);
  const from = mins(s.from), to = mins(s.to);
  if (from <= to) return s.days.includes(day) && p.minutes >= from && p.minutes < to;
  // Overnight: the early-morning part belongs to the previous day's window.
  return (s.days.includes(day) && p.minutes >= from) || (s.days.includes((day + 6) % 7) && p.minutes < to);
}

export function parseSchedule(raw: unknown): Schedule | null {
  const s = obj(raw);
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (typeof s.from !== "string" || typeof s.to !== "string" || !time.test(s.from) || !time.test(s.to)) return null;
  const days = Array.isArray(s.days) ? s.days.filter((d): d is number => typeof d === "number") : [0, 1, 2, 3, 4, 5, 6];
  return { from: s.from, to: s.to, days };
}

/** Is the café open at `now`, going by its weekly opening hours? */
export function isOpenAt(openingHours: unknown, now = new Date()): boolean {
  const week = obj(openingHours);
  const p = istParts(now);
  const day = DAY.indexOf(p.weekday);
  const hours = (d: number) => obj(week[DAY[d]]) as { closed?: boolean; open?: string; close?: string };
  const today = hours(day), yesterday = hours((day + 6) % 7);
  if (!today.closed && today.open && today.close) {
    const open = mins(today.open), close = mins(today.close);
    if (close > open ? p.minutes >= open && p.minutes < close : p.minutes >= open) return true;
  }
  // A late-night café is still open from yesterday's hours.
  return !yesterday.closed && !!yesterday.open && !!yesterday.close && mins(yesterday.close) <= mins(yesterday.open) && p.minutes < mins(yesterday.close);
}

/** Percentage off that applies to a category right now (0 when no happy hour is running). */
export function happyPercent(h: HappyHour, categoryId: string, now = new Date()): number {
  if (!h.enabled || !h.percentOff) return 0;
  if (h.categoryIds.length && !h.categoryIds.includes(categoryId)) return 0;
  return inWindow(h, now) ? h.percentOff : 0;
}

/** Discounted price, rounded to a whole rupee so menus don't show paise. */
export const happyPrice = (paise: number, percentOff: number) => (percentOff ? Math.round((paise * (100 - percentOff)) / 10_000) * 100 : paise);
