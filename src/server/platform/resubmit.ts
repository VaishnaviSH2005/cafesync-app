import { adminDb } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { fileExists } from "@/server/storage";
import { resubmitSchema } from "@/schemas/resubmit";
import { writeAudit } from "./audit";
import { transitionCafe, type Actor } from "./cafes";

/**
 * A rejected café's owner fixes the details and sends it back to the review queue.
 * Edits and the REJECTED → PENDING flip happen only while the café is still REJECTED.
 */
export async function resubmitCafe(cafeId: string, actor: Actor, raw: unknown) {
  const input = resubmitSchema.parse(raw);

  const docKeys = [
    ["TRADE_LICENCE", input.tradeLicenceKey],
    ["ID_PROOF", input.idProofKey],
  ] as const;
  for (const [, key] of docKeys) {
    if (key && (!key.startsWith("private/") || !(await fileExists(key)))) throw ApiError.badRequest("An uploaded document is missing. Please upload it again.");
  }

  await adminDb.$transaction(async (tx) => {
    const updated = await tx.cafe.updateMany({
      where: { id: cafeId, status: "REJECTED", deletedAt: null },
      data: {
        name: input.name, tagline: input.tagline ?? null, pincode: input.pincode, locality: input.locality,
        landmark: input.landmark ?? null, addressLine: input.addressLine, phones: input.phones,
        fssai: input.fssai, gstin: input.gstin ?? null, pan: input.pan,
      },
    });
    if (updated.count !== 1) throw ApiError.conflict("This café is no longer awaiting changes.");

    for (const [type, key] of docKeys) {
      if (!key) continue;
      await tx.cafeDocument.deleteMany({ where: { cafeId, type } });
      await tx.cafeDocument.create({ data: { cafeId, type, storageKey: key, fileName: `${type.toLowerCase()}-updated`, mimeType: key.endsWith(".pdf") ? "application/pdf" : "image/*", sizeBytes: 0 } });
    }
    await writeAudit({ action: "cafe.edit", actorId: actor.userId, actorRole: actor.role, cafeId, entity: "Cafe", entityId: cafeId, meta: { by: "owner", resubmission: true }, ip: actor.ip, userAgent: actor.userAgent }, tx);
  });

  return transitionCafe(cafeId, "resubmit", actor);
}
