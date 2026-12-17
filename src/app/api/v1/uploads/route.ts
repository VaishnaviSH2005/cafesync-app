import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { ApiError } from "@/server/http";
import { saveUpload, UploadError, type UploadKind } from "@/server/storage";

const kinds = z.enum(["logo", "cover", "item", "gallery", "upiqr"]);
const NEEDS = { logo: "cafe.settings.manage", cover: "cafe.settings.manage", gallery: "cafe.settings.manage", item: "menu.manage", upiqr: "cafe.billing.manage" } as const;

/** Image uploads for signed-in café users. Returns an opaque storage key to attach via the relevant API. */
export const POST = withAuth({ permission: ["menu.manage", "cafe.settings.manage"] }, async ({ req, principal }) => {
  const form = await req.formData();
  const kind = kinds.parse(form.get("kind")) as Extract<UploadKind, "logo" | "cover" | "item" | "gallery" | "upiqr">;
  if (!principal.permissions.has(NEEDS[kind])) throw ApiError.forbidden();
  const file = form.get("file");
  if (!(file instanceof File)) throw ApiError.badRequest("No file received");
  try {
    const saved = await saveUpload(Buffer.from(await file.arrayBuffer()), kind);
    return Response.json({ key: saved.key, sizeBytes: saved.sizeBytes }, { status: 201 });
  } catch (e) {
    if (e instanceof UploadError) throw ApiError.badRequest(e.message);
    throw e;
  }
});
