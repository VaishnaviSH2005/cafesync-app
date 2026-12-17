import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { ApiError } from "@/server/http";
import { getCafeDetail } from "@/server/platform/cafes";
import { signedFileUrl } from "@/server/security/signed";

export const GET = withAuth<{ id: string }>({ platform: true, permission: "platform.cafes.manage" }, async ({ params }) => {
  const id = z.uuid().safeParse(params.id);
  if (!id.success) throw ApiError.notFound("Café not found");
  const detail = await getCafeDetail(id.data);
  if (!detail) throw ApiError.notFound("Café not found");
  // Never expose raw storage keys: hand out short-lived signed links instead.
  const documents = detail.cafe.documents.map(({ storageKey, ...d }) => ({ ...d, url: signedFileUrl(storageKey, 600) }));
  return Response.json({ ...detail, cafe: { ...detail.cafe, documents } });
});
