/**
 * Automatic sanity checks shown to the Super Admin while reviewing a registration.
 * They never approve or reject anything by themselves: they point the reviewer at what to look at.
 */

export type CheckLevel = "pass" | "warn" | "fail";
export interface Check {
  id: string;
  label: string;
  level: CheckLevel;
  detail: string;
}

export interface VerificationInput {
  fssai: string | null;
  gstin: string | null;
  pan: string | null;
  pincode: string | null;
  latitude: number | null;
  longitude: number | null;
  phones: string[];
  documentTypes: string[];
  ownerPhoneVerified: boolean;
  /** Other (non-deleted) cafés that share a legal id or phone with this one. */
  duplicates: { id: string; name: string; field: "FSSAI" | "GSTIN" | "PAN" | "phone" }[];
}

/** Davangere city centre; registrations pinned far from it deserve a second look. */
export const DAVANGERE = { lat: 14.4644, lng: 75.9218 };
const MAX_KM_FROM_CENTRE = 40;

export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(bLat - aLat) / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLng - aLng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

const GST_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Official GSTIN check character (mod-36 weighted checksum over the first 14 characters). */
export function gstinCheckChar(first14: string): string | null {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = GST_CHARS.indexOf(first14[i]);
    if (v < 0) return null;
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return GST_CHARS[(36 - (sum % 36)) % 36];
}

export function verificationChecks(i: VerificationInput): Check[] {
  const out: Check[] = [];
  const add = (id: string, label: string, level: CheckLevel, detail: string) => out.push({ id, label, level, detail });

  add("phone", "Owner's phone verified by OTP", i.ownerPhoneVerified ? "pass" : "fail",
    i.ownerPhoneVerified ? "The owner proved they hold this number." : "Phone was never verified.");

  const docs = new Set(i.documentTypes);
  const missing = ["TRADE_LICENCE", "ID_PROOF"].filter((d) => !docs.has(d));
  add("docs", "Required documents uploaded", missing.length ? "fail" : "pass",
    missing.length ? `Missing: ${missing.join(", ").toLowerCase().replaceAll("_", " ")}.` : "Trade licence and owner ID are attached — open them below.");

  add("fssai", "FSSAI number format", i.fssai && /^\d{14}$/.test(i.fssai) ? "pass" : "fail",
    i.fssai ? "14 digits. Compare it with the number printed on the licence." : "No FSSAI number given.");

  if (i.gstin) {
    const okFormat = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(i.gstin);
    add("gstin", "GSTIN format", okFormat ? "pass" : "fail", okFormat ? "Structure is valid." : "Not a valid GSTIN structure.");
    if (okFormat) {
      add("gstin-state", "GSTIN state is Karnataka", i.gstin.startsWith("29") ? "pass" : "warn",
        i.gstin.startsWith("29") ? "State code 29." : `State code ${i.gstin.slice(0, 2)} — a Davangere café normally registers in Karnataka (29).`);
      add("gstin-checksum", "GSTIN check character", gstinCheckChar(i.gstin.slice(0, 14)) === i.gstin[14] ? "pass" : "warn",
        gstinCheckChar(i.gstin.slice(0, 14)) === i.gstin[14] ? "Check character matches." : "Check character does not match — the number may have a typo. Verify on the GST portal.");
      if (i.pan) {
        const same = i.gstin.slice(2, 12) === i.pan;
        add("gstin-pan", "GSTIN contains the PAN", same ? "pass" : "fail", same ? "The PAN inside the GSTIN matches the PAN given." : "A GSTIN embeds its holder's PAN; this one differs from the PAN supplied.");
      }
    }
  } else {
    add("gstin", "GSTIN", "warn", "Not provided (optional). Ask for it if the café turns over more than the GST threshold.");
  }

  add("pan", "PAN format", i.pan && /^[A-Z]{5}\d{4}[A-Z]$/.test(i.pan) ? "pass" : "fail", i.pan ? "Valid PAN structure." : "No PAN given.");

  add("pincode", "PIN code is in the Davangere area", i.pincode && /^577\d{3}$/.test(i.pincode) ? "pass" : "fail", i.pincode ?? "No PIN code.");

  if (i.latitude != null && i.longitude != null) {
    const km = distanceKm(DAVANGERE.lat, DAVANGERE.lng, i.latitude, i.longitude);
    add("location", "Map pin is near Davangere", km <= MAX_KM_FROM_CENTRE ? "pass" : "warn",
      km <= MAX_KM_FROM_CENTRE ? `${km.toFixed(1)} km from the city centre.` : `${km.toFixed(0)} km from Davangere — confirm the address.`);
  } else {
    add("location", "Map pin", "warn", "No pin dropped; judge by the written address.");
  }

  if (i.duplicates.length) {
    for (const d of i.duplicates) add(`dup-${d.field}-${d.id}`, `${d.field} already used by another café`, "fail", `Also on “${d.name}”.`);
  } else {
    add("duplicates", "No other café uses these IDs or phone numbers", "pass", "Checked FSSAI, GSTIN, PAN and contact numbers.");
  }
  return out;
}

export const summarize = (checks: Check[]) => ({
  fail: checks.filter((c) => c.level === "fail").length,
  warn: checks.filter((c) => c.level === "warn").length,
  pass: checks.filter((c) => c.level === "pass").length,
});
