import { hasUpiAddon, UPI_ADDON } from "@/lib/addons";
import { moduleOn } from "@/lib/modules";
import { cafeSettings } from "@/lib/cafe-settings";
import type { SettingsPatch } from "@/schemas/settings";
import { logActivity, type Staff } from "@/server/activity";
import { db } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { seal } from "@/server/security/secrets";
import { fileExists } from "@/server/storage";

type Raw = Record<string, unknown> & { razorpay?: { keyId?: string; keySecret?: string; webhookSecret?: string } };

export async function getSettings() {
  const c = await db.cafe.findFirstOrThrow({ select: { slug: true, accentColor: true, gstInclusive: true, serviceChargeBps: true, settings: true, latitude: true, longitude: true, featureFlags: true } });
  const raw = (c.settings ?? {}) as Raw;
  const s = cafeSettings(raw);
  const app = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return {
    accentColor: c.accentColor,
    gstInclusive: c.gstInclusive,
    serviceChargePct: c.serviceChargeBps / 100,
    requirePhone: s.requirePhone && moduleOn(c.featureFlags, "guestPhone"),
    phoneAllowed: moduleOn(c.featureFlags, "guestPhone"),
    hoursOnly: s.hoursOnly,
    minOrderPaise: s.minOrderPaise,
    geofence: s.geofence,
    hasLocation: c.latitude != null && c.longitude != null,
    billing: s.billing,
    /** Is the paid UPI add-on switched on for this café? */
    upiAddon: hasUpiAddon(c.featureFlags),
    happyHour: s.happyHour,
    // Never send the secrets back to a browser — only whether they're set.
    razorpay: { keyId: raw.razorpay?.keyId ?? "", hasSecret: !!raw.razorpay?.keySecret, hasWebhookSecret: !!raw.razorpay?.webhookSecret },
    webhookUrl: `${app}/api/public/webhooks/razorpay/${c.slug}`,
  };
}

export async function updateSettings(patch: SettingsPatch, staff: Staff, canManagePayments: boolean) {
  const c = await db.cafe.findFirstOrThrow({ select: { id: true, settings: true, latitude: true, featureFlags: true } });
  const raw = { ...((c.settings ?? {}) as Raw) };
  const { accentColor, gstInclusive, serviceChargePct, razorpay, billing, ...rules } = patch;

  // Where the money goes (UPI ID, scanner, gateway keys) needs the payments permission.
  const now = cafeSettings(raw).billing;
  const changesPayee = (["upiId", "upiQrKey"] as const).some((k) => billing?.[k] !== undefined && billing[k] !== now[k]);
  if (!canManagePayments && (razorpay !== undefined || changesPayee)) throw ApiError.forbidden("Only the owner can change payment details");
  // UPI payments is a paid add-on. Without it a café can still clear what it saved, but not set a new payee.
  const setsPayee = (["upiId", "upiQrKey"] as const).some((k) => !!billing?.[k] && billing[k] !== now[k]);
  if (rules.requirePhone && !moduleOn(c.featureFlags, "guestPhone")) throw ApiError.forbidden("Asking guests for a mobile number isn't switched on for your café. Ask CafeOS to allow it.");
  if (setsPayee && !hasUpiAddon(c.featureFlags)) throw ApiError.forbidden(`${UPI_ADDON.name} is a paid add-on (₹499 a month). Ask CafeOS to switch it on for your café.`);
  if (billing?.upiQrKey && billing.upiQrKey !== now.upiQrKey && !(await fileExists(billing.upiQrKey))) throw ApiError.badRequest("Upload the scanner picture again");
  if (rules.geofence?.enabled && c.latitude == null) throw ApiError.conflict("Add your café's map location on the profile page first");

  Object.assign(raw, rules);
  if (billing) raw.billing = { ...cafeSettings(raw).billing, ...billing };
  if (razorpay === null) delete raw.razorpay;
  else if (razorpay) {
    const prev = raw.razorpay?.keyId === razorpay.keyId ? raw.razorpay : undefined;
    const keySecret = razorpay.keySecret ? seal(razorpay.keySecret) : prev?.keySecret;
    if (!keySecret) throw ApiError.badRequest("Enter the key secret for this key id");
    raw.razorpay = { keyId: razorpay.keyId, keySecret, webhookSecret: razorpay.webhookSecret ? seal(razorpay.webhookSecret) : prev?.webhookSecret };
  }

  await db.cafe.updateMany({
    data: {
      settings: raw as object,
      ...(accentColor ? { accentColor } : {}),
      ...(gstInclusive !== undefined ? { gstInclusive } : {}),
      ...(serviceChargePct !== undefined ? { serviceChargeBps: Math.round(serviceChargePct * 100) } : {}),
    },
  });
  await logActivity(staff, "settings.update", "Cafe", c.id, { changed: Object.keys(patch) });
  return getSettings();
}
