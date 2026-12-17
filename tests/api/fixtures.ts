import { istParts } from "@/lib/reservation-rules";
import { hashPassword } from "@/server/auth/password";
import { adminDb } from "@/server/db/client";
import { STAFF_PRESETS } from "@/server/auth/permissions";
import { Client, PDF, PNG, fileForm, randomMobile, uid } from "./client";

export const ADMIN = { email: "api-admin@test.local", password: "ApiAdmin#123" };
export const PASSWORD = "Sup3rSecret!";

/** An already-APPROVED café with an owner, manager, cashier and kitchen user (created directly in the DB). */
export async function createApprovedCafe(label = "x") {
  const id = `${label}${uid()}`.toLowerCase();
  const hash = await hashPassword(PASSWORD);
  const cafe = await adminDb.cafe.create({
    data: {
      slug: `api-${id}`, name: `API Café ${id}`, status: "APPROVED", approvedAt: new Date(), phones: [], cuisines: [], city: "Davangere", locality: "MCC B Block",
      openingHours: Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, { closed: false, open: "08:00", close: "22:00" }])),
      settings: { reservations: { enabled: true, durationMin: 90, minLeadMin: 30, maxAdvanceDays: 30, autoConfirm: false, maxPerPhone: 3 } },
    },
  });
  const mk = (role: "OWNER" | "MANAGER" | "STAFF", key: string, preset?: "CASHIER" | "KITCHEN") =>
    adminDb.user.create({
      data: {
        cafeId: cafe.id, email: `${key}-${id}@test.local`, name: `${key} ${id}`, passwordHash: hash, role,
        preset: preset ?? "CUSTOM", permissions: preset ? STAFF_PRESETS[preset].permissions : [],
        phone: `+91${randomMobile()}`,
      },
    });
  const [owner, manager, cashier, kitchen] = await Promise.all([
    mk("OWNER", "owner"), mk("MANAGER", "manager"), mk("STAFF", "cashier", "CASHIER"), mk("STAFF", "kitchen", "KITCHEN"),
  ]);
  return { cafe, owner, manager, cashier, kitchen, password: PASSWORD };
}

export async function adminClient() {
  const c = new Client();
  if (!(await c.login(ADMIN.email, ADMIN.password))) throw new Error("admin login failed in test setup");
  return c;
}

/** Walk the real public registration flow (OTP → uploads → autosave → submit). Returns the new PENDING café. */
export async function registerCafe(overrides: Record<string, unknown> = {}) {
  const c = new Client();
  const id = uid();
  const phone = randomMobile();
  const email = `reg-${id}@test.local`;

  const sent = await (await c.post("/api/public/otp/send", { phone })).json();
  await c.post("/api/public/otp/verify", { phone, code: sent.devCode });

  const up = async (kind: string, data: Buffer, name: string, type: string) =>
    (await (await c.req("/api/public/register/upload", { method: "POST", body: fileForm(kind, data, name, type) })).json()).key as string;
  const logoKey = await up("logo", PNG, "logo.png", "image/png");
  const tradeLicenceKey = await up("document", PDF, "licence.pdf", "application/pdf");
  const idProofKey = await up("document", PNG, "id.png", "image/png");

  const hours = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, { closed: false, open: "08:00", close: "22:00" }]));
  const body = {
    ownerName: `Owner ${id}`, ownerPhone: phone, ownerEmail: email, password: PASSWORD, acceptTerms: true,
    name: `Reg Café ${id}`, tagline: "Test café", cuisines: ["South Indian", "Tiffin"], logoKey,
    pincode: "577004", locality: "MCC B Block", landmark: "Near circle", addressLine: "12, Test Road",
    latitude: 14.4644, longitude: 75.9218, phones: [phone], instagram: "@testcafe", openingHours: hours,
    fssai: "11222333000111", gstin: "29ABCDE1234F1Z5", pan: "ABCDE1234F", tradeLicenceKey, idProofKey,
    tableCount: 6, services: ["DINE_IN", "TAKEAWAY"], gstInclusive: false, serviceChargePct: 5, printerType: "THERMAL_80",
    ...overrides,
  };
  const res = await c.post("/api/public/register/submit", body);
  const json = await res.json();
  return { client: c, res, json, body, email, phone, password: PASSWORD, cafeId: json.cafeId as string };
}

/** Remove every row created for a set of cafés (FK cascades handle the tree) and their users. */
export async function cleanup(cafeIds: string[]) {
  if (cafeIds.length) await adminDb.cafe.deleteMany({ where: { id: { in: cafeIds } } });
}

export const futureSlot = (daysAhead = 2, time = "19:00") => {
  return { date: istParts(new Date(Date.now() + daysAhead * 86_400_000)).date, time };
};

/** Sign in (retrying once: the first hit on a cold dev server can race route compilation). */
export async function login(email: string, password = PASSWORD) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const c = new Client();
    if (await c.login(email, password)) return c;
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`login failed for ${email}`);
}
export async function loginAll(...emails: string[]) {
  const out: Client[] = [];
  for (const e of emails) out.push(await login(e));
  return out;
}
