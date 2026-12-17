import type { z } from "zod";
import { normalizeIndianPhone } from "@/lib/phone";
import { reservationSettings } from "@/lib/reservation-rules";
import { db } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { publicUrl } from "@/server/storage";
import type { photoInput, profilePatch } from "@/schemas/cafe-profile";

export async function getProfile() {
  const c = await db.cafe.findFirstOrThrow();
  const settings = (c.settings ?? {}) as { orderingEnabled?: boolean; autoAcceptOrders?: boolean };
  return {
    slug: c.slug, name: c.name, tagline: c.tagline, cuisines: c.cuisines, logo: publicUrl(c.logoUrl), cover: publicUrl(c.coverUrl),
    city: c.city, pincode: c.pincode, locality: c.locality, landmark: c.landmark, addressLine: c.addressLine, latitude: c.latitude, longitude: c.longitude,
    phones: c.phones, email: c.email, social: c.social, openingHours: c.openingHours, services: c.services, gstInclusive: c.gstInclusive,
    serviceChargePct: c.serviceChargeBps / 100, fssai: c.fssai, gstin: c.gstin, pan: c.pan, status: c.status,
    reservations: reservationSettings(c.settings), orderingEnabled: settings.orderingEnabled ?? true, autoAcceptOrders: settings.autoAcceptOrders ?? true,
  };
}

export async function updateProfile(patch: z.output<typeof profilePatch>) {
  const c = await db.cafe.findFirstOrThrow({ select: { id: true, settings: true, social: true } });
  const { logoKey, coverKey, serviceChargePct, reservations, orderingEnabled, autoAcceptOrders, social, phones, ...rest } = patch;

  let phonesNorm: string[] | undefined;
  if (phones) {
    phonesNorm = phones.map((p) => normalizeIndianPhone(p) ?? "");
    if (phonesNorm.some((p) => !p)) throw ApiError.badRequest("Enter valid 10-digit mobile numbers");
  }
  const settings = { ...((c.settings ?? {}) as Record<string, unknown>) };
  if (reservations) settings.reservations = reservations;
  if (orderingEnabled !== undefined) settings.orderingEnabled = orderingEnabled;
  if (autoAcceptOrders !== undefined) settings.autoAcceptOrders = autoAcceptOrders;

  await db.cafe.updateMany({
    data: {
      ...rest,
      ...(logoKey ? { logoUrl: logoKey } : {}),
      ...(coverKey !== undefined ? { coverUrl: coverKey } : {}),
      ...(serviceChargePct !== undefined ? { serviceChargeBps: Math.round(serviceChargePct * 100) } : {}),
      ...(phonesNorm ? { phones: phonesNorm } : {}),
      ...(social ? { social: { ...((c.social ?? {}) as object), ...social } } : {}),
      ...(reservations || orderingEnabled !== undefined || autoAcceptOrders !== undefined ? { settings: settings as object } : {}),
    },
  });
  return getProfile();
}

// ── Gallery ──
const MAX_PHOTOS = 12;
export async function listPhotos() {
  return (await db.cafePhoto.findMany({ orderBy: { sortOrder: "asc" } })).map((p) => ({ id: p.id, caption: p.caption, url: publicUrl(p.storageKey)!, sortOrder: p.sortOrder }));
}
export async function addPhoto(input: z.output<typeof photoInput>) {
  if ((await db.cafePhoto.count()) >= MAX_PHOTOS) throw ApiError.conflict(`You can show up to ${MAX_PHOTOS} photos. Remove one first.`);
  const last = await db.cafePhoto.aggregate({ _max: { sortOrder: true } });
  const p = await db.cafePhoto.create({ data: { storageKey: input.key, caption: input.caption ?? null, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
  return { id: p.id, caption: p.caption, url: publicUrl(p.storageKey)! };
}
export async function updatePhoto(id: string, caption: string | null) {
  const res = await db.cafePhoto.updateMany({ where: { id }, data: { caption } });
  if (res.count === 0) throw ApiError.notFound("Photo not found");
}
export async function deletePhoto(id: string) {
  const res = await db.cafePhoto.deleteMany({ where: { id } });
  if (res.count === 0) throw ApiError.notFound("Photo not found");
}
