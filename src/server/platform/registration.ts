import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { normalizeIndianPhone } from "@/lib/phone";
import { adminDb } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { hashPassword } from "@/server/auth/password";
import { notify } from "@/server/notify";
import { fileExists } from "@/server/storage";
import type { z } from "zod";
import { submitSchema } from "@/schemas/register";
import { writeAudit } from "./audit";
import { uniqueSlug } from "./slug";

export const DRAFT_COOKIE = "cafeos_reg";
const DRAFT_TTL_MS = 14 * 24 * 3600_000;
const MAX_DRAFT_BYTES = 40_000;

export interface DraftFile {
  key: string;
  kind: "logo" | "cover" | "document";
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

/** Server-side shape of RegistrationDraft.data. The password is never part of it. */
export interface DraftData {
  values: Record<string, unknown>;
  verifiedPhone?: string;
  files: DraftFile[];
}

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

/** Fields that must never be persisted in a draft, whatever the client sends. */
const FORBIDDEN_DRAFT_KEYS = ["password", "confirmPassword", "acceptTerms"];

export async function getDraft() {
  const token = (await cookies()).get(DRAFT_COOKIE)?.value;
  if (!token) return null;
  const draft = await adminDb.registrationDraft.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!draft || draft.expiresAt < new Date()) return null;
  return { ...draft, data: normalize(draft.data) };
}

/** Existing draft, or a fresh one with its httpOnly cookie set. */
export async function ensureDraft() {
  const existing = await getDraft();
  if (existing) return existing;
  const token = randomBytes(24).toString("base64url");
  const draft = await adminDb.registrationDraft.create({
    data: { tokenHash: hashToken(token), data: { values: {}, files: [] }, expiresAt: new Date(Date.now() + DRAFT_TTL_MS) },
  });
  (await cookies()).set(DRAFT_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: DRAFT_TTL_MS / 1000,
  });
  return { ...draft, data: normalize(draft.data) };
}

function normalize(raw: unknown): DraftData {
  const d = (raw ?? {}) as Partial<DraftData>;
  return { values: d.values ?? {}, verifiedPhone: d.verifiedPhone, files: d.files ?? [] };
}

export async function saveDraftValues(values: Record<string, unknown>, step: number) {
  const draft = await ensureDraft();
  const clean = Object.fromEntries(Object.entries(values).filter(([k]) => !FORBIDDEN_DRAFT_KEYS.includes(k)));
  const data: DraftData = { ...draft.data, values: { ...draft.data.values, ...clean } };
  // If the owner changed their phone number the earlier verification no longer applies.
  const phone = typeof clean.ownerPhone === "string" ? normalizeIndianPhone(clean.ownerPhone) : null;
  if (phone && data.verifiedPhone && data.verifiedPhone !== phone) data.verifiedPhone = undefined;
  if (JSON.stringify(data).length > MAX_DRAFT_BYTES) throw ApiError.badRequest("Draft too large");
  await adminDb.registrationDraft.update({
    where: { id: draft.id },
    data: { data: data as object, step: Math.max(0, Math.min(step, 4)), expiresAt: new Date(Date.now() + DRAFT_TTL_MS) },
  });
  return data;
}

export async function markPhoneVerified(phone: string) {
  const draft = await ensureDraft();
  await adminDb.registrationDraft.update({
    where: { id: draft.id },
    data: { data: { ...draft.data, verifiedPhone: phone } as object },
  });
}

export async function attachFile(file: DraftFile) {
  const draft = await ensureDraft();
  // Replace any previous upload of the same slot for logo/cover.
  const files = [...draft.data.files.filter((f) => f.kind === "document" || f.kind !== file.kind), file].slice(-12);
  await adminDb.registrationDraft.update({ where: { id: draft.id }, data: { data: { ...draft.data, files } as object } });
}

export interface SubmitContext {
  ip?: string;
  userAgent?: string;
}

/**
 * Turn a completed draft into a PENDING cafe + OWNER account. Everything is re-validated here;
 * nothing the form claimed (phone verified, files uploaded) is trusted without checking the draft.
 */
export async function submitRegistration(raw: unknown, ctx: SubmitContext = {}) {
  const input = submitSchema.parse(raw);
  const draft = await getDraft();
  if (!draft) throw ApiError.badRequest("Your registration session expired. Please start again.");
  const result = await createCafeFromDraft(input, draft, ctx);
  (await cookies()).delete(DRAFT_COOKIE);
  return result;
}

/** Request-independent core of `submitRegistration` (also what the integration tests exercise). */
export async function createCafeFromDraft(
  input: z.output<typeof submitSchema>,
  draft: { id: string; data: DraftData },
  ctx: SubmitContext = {},
) {

  const phone = normalizeIndianPhone(input.ownerPhone)!;
  if (draft.data.verifiedPhone !== phone) throw ApiError.badRequest("Please verify your phone number with the OTP.");

  // Every referenced file must be one this very draft uploaded, and still exist.
  const owned = new Map(draft.data.files.map((f) => [f.key, f]));
  const keys = [input.logoKey, input.coverKey, input.tradeLicenceKey, input.idProofKey].filter((k): k is string => !!k);
  for (const k of keys) {
    if (!owned.has(k) || !(await fileExists(k))) throw ApiError.badRequest("An uploaded file is missing. Please upload it again.");
  }

  const email = input.ownerEmail.toLowerCase();
  const [emailTaken, phoneTaken] = await Promise.all([
    adminDb.user.findUnique({ where: { email }, select: { id: true } }),
    adminDb.user.findUnique({ where: { phone }, select: { id: true } }),
  ]);
  if (emailTaken) throw ApiError.conflict("An account with this email already exists. Try signing in.");
  if (phoneTaken) throw ApiError.conflict("An account with this phone number already exists. Try signing in.");

  const passwordHash = await hashPassword(input.password);
  const slug = await uniqueSlug(input.name);
  const docs = [
    { type: "TRADE_LICENCE" as const, file: owned.get(input.tradeLicenceKey)! },
    { type: "ID_PROOF" as const, file: owned.get(input.idProofKey)! },
  ];

  const { cafe, user } = await adminDb.$transaction(async (tx) => {
    const cafe = await tx.cafe.create({
      data: {
        slug,
        name: input.name,
        tagline: input.tagline,
        logoUrl: input.logoKey, // storage key; resolve with publicUrl()
        coverUrl: input.coverKey,
        cuisines: input.cuisines,
        status: "PENDING",
        submittedAt: new Date(),
        city: "Davangere",
        pincode: input.pincode,
        locality: input.locality,
        landmark: input.landmark,
        addressLine: input.addressLine,
        latitude: input.latitude,
        longitude: input.longitude,
        phones: input.phones,
        email,
        social: { instagram: input.instagram, facebook: input.facebook, website: input.website },
        openingHours: input.openingHours,
        fssai: input.fssai,
        gstin: input.gstin,
        pan: input.pan,
        services: input.services,
        gstInclusive: input.gstInclusive,
        serviceChargeBps: Math.round(input.serviceChargePct * 100),
        printerType: input.printerType,
        settings: { requestedTables: input.tableCount, autoAcceptOrders: true, orderingEnabled: true },
      },
    });
    const user = await tx.user.create({
      data: {
        cafeId: cafe.id,
        email,
        phone,
        name: input.ownerName,
        passwordHash,
        role: "OWNER",
        permissions: [],
        phoneVerifiedAt: new Date(),
      },
    });
    await tx.cafeDocument.createMany({
      data: docs.map(({ type, file }) => ({
        cafeId: cafe.id,
        type,
        storageKey: file.key,
        fileName: file.fileName.slice(0, 120),
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
      })),
    });
    await writeAudit(
      { action: "cafe.submit", actorId: user.id, actorRole: "OWNER", cafeId: cafe.id, entity: "Cafe", entityId: cafe.id, ip: ctx.ip, userAgent: ctx.userAgent, meta: { slug } },
      tx,
    );
    await tx.registrationDraft.delete({ where: { id: draft.id } });
    return { cafe, user };
  });

  await notify({
    channel: "EMAIL",
    template: "cafe.submitted",
    to: email,
    subject: "We've received your CafeOS registration",
    body: `Hi ${input.ownerName}, thanks for registering ${input.name}. Our team will review it shortly and you'll hear from us by email and SMS.`,
    cafeId: cafe.id,
    userId: user.id,
  });

  return { cafeId: cafe.id, slug, email };
}

export async function isEmailTaken(email: string): Promise<boolean> {
  return !!(await adminDb.user.findUnique({ where: { email: email.toLowerCase() }, select: { id: true } }));
}

export async function isPhoneTaken(phone: string): Promise<boolean> {
  return !!(await adminDb.user.findUnique({ where: { phone }, select: { id: true } }));
}
