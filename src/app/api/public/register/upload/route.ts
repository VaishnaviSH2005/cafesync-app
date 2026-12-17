import { z } from "zod";
import { ApiError, publicRoute } from "@/server/http";
import { attachFile, ensureDraft } from "@/server/platform/registration";
import { saveUpload, UploadError } from "@/server/storage";

const kinds = z.enum(["logo", "cover", "document"]);

export const POST = publicRoute({ name: "upload", limit: 40, windowSec: 3600 }, async (req) => {
  const form = await req.formData();
  const kind = kinds.parse(form.get("kind"));
  const file = form.get("file");
  if (!(file instanceof File)) throw ApiError.badRequest("No file received");

  await ensureDraft();
  try {
    const saved = await saveUpload(Buffer.from(await file.arrayBuffer()), kind);
    const fileName = file.name.replace(/[^\w.\- ()]/g, "_").slice(0, 120) || "upload";
    await attachFile({ key: saved.key, kind, fileName, mimeType: saved.mimeType, sizeBytes: saved.sizeBytes });
    return Response.json({ key: saved.key, fileName, sizeBytes: saved.sizeBytes });
  } catch (e) {
    if (e instanceof UploadError) throw ApiError.badRequest(e.message);
    throw e;
  }
});
