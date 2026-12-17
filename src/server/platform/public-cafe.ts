import { createHash, randomBytes } from "node:crypto";
import { cafeSettings, happyPercent, happyPrice, inWindow, parseSchedule } from "@/lib/cafe-settings";
import { istParts, istToDate, checkSlot, reservationSettings, slotMessage, HOLDING_STATUSES, type ReservationSettings } from "@/lib/reservation-rules";
import { adminDb } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { notify } from "@/server/notify";
import { publicUrl } from "@/server/storage";

/**
 * Everything the public (no-sign-in) side of a café needs: its page, which tables are free for a
 * time slot, and guest bookings. These run as the platform client with an EXPLICIT cafeId resolved
 * from the slug / booking token — never from anything else the visitor sent.
 */

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

const OPEN = { status: "APPROVED" as const, deletedAt: null };

/** The café's booking rules, unless the platform has switched reservations off for it. */
const bookingRules = (cafe: { settings: unknown; featureFlags: unknown }) => {
  const rules = reservationSettings(cafe.settings);
  return (cafe.featureFlags as { reservations?: boolean } | null)?.reservations === false ? { ...rules, enabled: false } : rules;
};

export async function findPublicCafe(slug: string) {
  return adminDb.cafe.findFirst({ where: { slug: slug.toLowerCase(), ...OPEN } });
}

export async function findPublicCafeByTableToken(token: string) {
  const table = await adminDb.table.findFirst({
    where: { token, deletedAt: null, isActive: true, cafe: OPEN },
    include: { cafe: true, zone: { select: { name: true } } },
  });
  return table;
}

export async function publicMenu(cafeId: string) {
  const cats = await adminDb.menuCategory.findMany({
    where: { cafeId, deletedAt: null, isActive: true },
    orderBy: { sortOrder: "asc" },
    include: {
      items: {
        where: { deletedAt: null },
        orderBy: { sortOrder: "asc" },
        include: {
          variants: { orderBy: { sortOrder: "asc" } },
          modifierLinks: { orderBy: { sortOrder: "asc" }, include: { group: { include: { modifiers: { where: { isAvailable: true }, orderBy: { sortOrder: "asc" } } } } } },
        },
      },
    },
  });
  const cafe = await adminDb.cafe.findUniqueOrThrow({ where: { id: cafeId }, select: { settings: true } });
  const { happyHour } = cafeSettings(cafe.settings);
  return cats
    // "Breakfast only" categories disappear outside their hours.
    .filter((c) => { const s = parseSchedule(c.schedule); return !s || inWindow(s); })
    .map((c) => { const off = happyPercent(happyHour, c.id); return {
      id: c.id, name: c.name, nameKn: c.nameKn,
      items: c.items.map((i) => ({
        offPercent: off,
        id: i.id, name: i.name, nameKn: i.nameKn, description: i.description, descriptionKn: i.descriptionKn,
        image: publicUrl(i.imageUrl), diet: i.diet, pricePaise: happyPrice(i.pricePaise, off), tags: i.tags, isAvailable: i.isAvailable && (i.stockCount == null || i.stockCount > 0),
        prepMinutes: i.prepMinutes,
        variants: i.variants.map((v) => ({ id: v.id, name: v.name, nameKn: v.nameKn, pricePaise: happyPrice(v.pricePaise, off), isDefault: v.isDefault })),
        groups: i.modifierLinks.map((l) => ({
          id: l.group.id, name: l.group.name, nameKn: l.group.nameKn, minSelect: l.group.minSelect, maxSelect: l.group.maxSelect,
          options: l.group.modifiers.map((m) => ({ id: m.id, name: m.name, nameKn: m.nameKn, pricePaise: m.pricePaise })),
        })),
      })),
    }; })
    .filter((c) => c.items.length > 0);
}

export type TableState = "free" | "booked" | "too_small";

/** Table ids that already hold a booking overlapping [startsAt, endsAt). */
export async function busyTableIds(cafeId: string, startsAt: Date, endsAt: Date): Promise<Set<string>> {
  const rows = await adminDb.reservation.findMany({
    where: { cafeId, status: { in: HOLDING_STATUSES }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
    select: { tableId: true },
  });
  return new Set(rows.map((r) => r.tableId));
}

export async function publicCafePage(slug: string, slot?: { date: string; time: string; party: number }) {
  const cafe = await findPublicCafe(slug);
  if (!cafe) return null;
  const settings = bookingRules(cafe);

  const [photos, tables, menu] = await Promise.all([
    adminDb.cafePhoto.findMany({ where: { cafeId: cafe.id }, orderBy: { sortOrder: "asc" } }),
    adminDb.table.findMany({ where: { cafeId: cafe.id, deletedAt: null, isActive: true }, orderBy: { number: "asc" }, include: { zone: { select: { name: true } } } }),
    publicMenu(cafe.id),
  ]);

  let busy = new Set<string>();
  let slotInfo: { startsAt: string; endsAt: string; problem: string | null } | null = null;
  if (slot) {
    const startsAt = istToDate(slot.date, slot.time);
    if (startsAt) {
      const endsAt = new Date(startsAt.getTime() + settings.durationMin * 60_000);
      const problem = checkSlot({ startsAt, hours: cafe.openingHours as never, settings });
      slotInfo = { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), problem: problem ? slotMessage(problem) : null };
      busy = await busyTableIds(cafe.id, startsAt, endsAt);
    }
  }

  const social = (cafe.social ?? {}) as { instagram?: string; facebook?: string; website?: string };
  return {
    cafe: {
      slug: cafe.slug, name: cafe.name, tagline: cafe.tagline, cuisines: cafe.cuisines, logo: publicUrl(cafe.logoUrl), cover: publicUrl(cafe.coverUrl),
      locality: cafe.locality, city: cafe.city, landmark: cafe.landmark, addressLine: cafe.addressLine, latitude: cafe.latitude, longitude: cafe.longitude,
      phones: cafe.phones, social, openingHours: cafe.openingHours, services: cafe.services, accent: cafe.accentColor,
    },
    reservations: { enabled: settings.enabled, durationMin: settings.durationMin, autoConfirm: settings.autoConfirm, minLeadMin: settings.minLeadMin, maxAdvanceDays: settings.maxAdvanceDays },
    photos: photos.map((p) => ({ id: p.id, url: publicUrl(p.storageKey)!, caption: p.caption })),
    tables: tables.map((t) => ({
      id: t.id, number: t.number, label: t.label, capacity: t.capacity, zone: t.zone?.name ?? null,
      posX: t.posX, posY: t.posY, shape: t.shape, rotation: t.rotation,
      state: (slot ? (busy.has(t.id) ? "booked" : t.capacity < slot.party ? "too_small" : "free") : "free") satisfies TableState,
    })),
    menu,
    slot: slotInfo,
    now: istParts(new Date()),
  };
}

// ── Booking ───────────────────────────────────────────────────────────────

export interface NewBooking {
  cafeId: string;
  tableId: string;
  guestName: string;
  guestPhone: string; // E.164
  partySize: number;
  startsAt: Date;
  note: string | null;
  /** Staff-entered bookings skip the café's accept/decline step. */
  forceConfirmed?: boolean;
  settings: ReservationSettings;
}

export const isConflict = (e: unknown) => {
  const text = `${(e as Error)?.message ?? ""} ${JSON.stringify((e as { cause?: unknown })?.cause ?? {})}`;
  return text.includes("no_double_booking") || text.includes("23P01");
};

/** Insert a booking. Races between two guests are settled by the database, not by this code. */
export async function insertReservation(b: NewBooking, createdByStaff = false) {
  const token = randomBytes(18).toString("base64url");
  const endsAt = new Date(b.startsAt.getTime() + b.settings.durationMin * 60_000);
  try {
    const row = await adminDb.reservation.create({
      data: {
        cafeId: b.cafeId, tableId: b.tableId, guestName: b.guestName, guestPhone: b.guestPhone, partySize: b.partySize,
        startsAt: b.startsAt, endsAt, note: b.note, tokenHash: hashToken(token),
        status: b.forceConfirmed || b.settings.autoConfirm ? "CONFIRMED" : "PENDING",
      },
    });
    return { reservation: row, token, createdByStaff };
  } catch (e) {
    if (isConflict(e)) throw ApiError.conflict("Sorry — that table was just booked for this time. Please pick another.");
    throw e;
  }
}

export async function createPublicReservation(cafeSlug: string, beforeInsert: () => Promise<void>, input: { tableId: string; guestName: string; guestPhone: string; partySize: number; date: string; time: string; note: string | null }) {
  const cafe = await findPublicCafe(cafeSlug);
  if (!cafe) throw ApiError.notFound("Café not found");
  const settings = bookingRules(cafe);
  const startsAt = istToDate(input.date, input.time);
  if (!startsAt) throw ApiError.badRequest("That date or time isn't valid");
  const problem = checkSlot({ startsAt, hours: cafe.openingHours as never, settings });
  if (problem) throw ApiError.badRequest(slotMessage(problem));

  const table = await adminDb.table.findFirst({ where: { id: input.tableId, cafeId: cafe.id, deletedAt: null, isActive: true } });
  if (!table) throw ApiError.notFound("That table isn't available");
  if (input.partySize > table.capacity) throw ApiError.badRequest(`Table ${table.number} seats ${table.capacity}. Pick a bigger table for ${input.partySize} guests.`);

  const active = await adminDb.reservation.count({ where: { cafeId: cafe.id, guestPhone: input.guestPhone, status: { in: ["PENDING", "CONFIRMED"] }, endsAt: { gt: new Date() } } });
  if (active >= settings.maxPerPhone) throw ApiError.conflict(`You already have ${active} upcoming bookings here. Cancel one to book another.`);

  // Fail fast (before the guest's one-time code is spent) if somebody already holds this slot.
  const endsAt = new Date(startsAt.getTime() + settings.durationMin * 60_000);
  if ((await busyTableIds(cafe.id, startsAt, endsAt)).has(table.id)) throw ApiError.conflict("That table is already booked for this time. Please pick another.");
  await beforeInsert();

  const { reservation, token } = await insertReservation({ cafeId: cafe.id, tableId: table.id, guestName: input.guestName, guestPhone: input.guestPhone, partySize: input.partySize, startsAt, note: input.note, settings });
  const when = `${istParts(startsAt).date} ${istParts(startsAt).time}`;
  const confirmed = reservation.status === "CONFIRMED";
  await notify({
    channel: "SMS", template: confirmed ? "reservation.confirmed" : "reservation.received", to: input.guestPhone, cafeId: cafe.id,
    body: confirmed
      ? `Your table at ${cafe.name} is confirmed: ${when} IST, table ${table.number}, ${input.partySize} guests.`
      : `${cafe.name} received your request for ${when} IST (table ${table.number}). You'll get an SMS when they confirm.`,
  });
  const owner = await adminDb.user.findFirst({ where: { cafeId: cafe.id, role: "OWNER", deletedAt: null }, select: { id: true, email: true } });
  if (owner) {
    await notify({
      channel: "EMAIL", template: "reservation.new", to: owner.email, cafeId: cafe.id, userId: owner.id,
      subject: `New table booking · ${input.guestName} · ${when}`,
      body: `${input.guestName} (${input.guestPhone}) booked table ${table.number} for ${input.partySize} on ${when} IST. ${confirmed ? "Auto-confirmed." : "Open Reservations in your dashboard to accept or decline."}`,
    });
  }
  return { id: reservation.id, status: reservation.status, token, tableNumber: table.number, startsAt: startsAt.toISOString() };
}

export async function reservationByToken(token: string) {
  const r = await adminDb.reservation.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { table: { select: { number: true, label: true } }, cafe: { select: { name: true, slug: true, phones: true, addressLine: true, locality: true, status: true } } },
  });
  return r && r.cafe.status === "APPROVED" ? r : null;
}

export async function cancelByToken(token: string) {
  const r = await reservationByToken(token);
  if (!r) throw ApiError.notFound("Booking not found");
  if (!["PENDING", "CONFIRMED"].includes(r.status)) throw ApiError.conflict("This booking can no longer be cancelled");
  const res = await adminDb.reservation.updateMany({ where: { id: r.id, status: { in: ["PENDING", "CONFIRMED"] } }, data: { status: "CANCELLED" } });
  if (res.count !== 1) throw ApiError.conflict("This booking can no longer be cancelled");
  return { id: r.id, status: "CANCELLED" as const };
}

/** A booking taken by staff (phone / walk-in). Auto-confirmed; bypasses the guest-only lead time and OTP. */
export async function createStaffReservation(cafeId: string, input: { tableId: string; guestName: string; guestPhone: string; partySize: number; date: string; time: string; note: string | null }) {
  const cafe = await adminDb.cafe.findFirst({ where: { id: cafeId, ...OPEN } });
  if (!cafe) throw ApiError.notFound("Café not found");
  const settings = bookingRules(cafe);
  const startsAt = istToDate(input.date, input.time);
  if (!startsAt) throw ApiError.badRequest("That date or time isn't valid");
  const problem = checkSlot({ startsAt, hours: cafe.openingHours as never, settings: { ...settings, enabled: true, minLeadMin: 0, maxAdvanceDays: 90 } });
  if (problem) throw ApiError.badRequest(slotMessage(problem));
  const table = await adminDb.table.findFirst({ where: { id: input.tableId, cafeId, deletedAt: null, isActive: true } });
  if (!table) throw ApiError.badRequest("Pick a valid table");
  if (input.partySize > table.capacity) throw ApiError.badRequest(`Table ${table.number} seats ${table.capacity}`);
  const { reservation } = await insertReservation({ cafeId, tableId: table.id, guestName: input.guestName, guestPhone: input.guestPhone, partySize: input.partySize, startsAt, note: input.note, forceConfirmed: true, settings }, true);
  return reservation;
}
