import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { ApiError } from "@/server/http";
import { deletePhoto, updatePhoto } from "@/server/owner/profile";

const id = (v: string) => { const r = z.uuid().safeParse(v); if (!r.success) throw ApiError.notFound("Photo not found"); return r.data; };
export const PATCH = withAuth<{ id: string }>({ permission: "cafe.settings.manage" }, async ({ req, params }) => {
  const { caption } = z.object({ caption: z.string().trim().max(100).nullable() }).parse(await req.json());
  await updatePhoto(id(params.id), caption || null);
  return Response.json({ ok: true });
});
export const DELETE = withAuth<{ id: string }>({ permission: "cafe.settings.manage" }, async ({ params }) => {
  await deletePhoto(id(params.id));
  return Response.json({ ok: true });
});
