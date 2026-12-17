import { z } from "zod";
import { zoneInput } from "@/schemas/tables";
import { withAuth } from "@/server/auth/guard";
import { ApiError } from "@/server/http";
import { deleteZone, renameZone } from "@/server/owner/tables";

const id = (v: string) => { const r = z.uuid().safeParse(v); if (!r.success) throw ApiError.notFound("Zone not found"); return r.data; };
export const PATCH = withAuth<{ id: string }>({ permission: "tables.manage" }, async ({ req, params }) =>
  Response.json(await renameZone(id(params.id), zoneInput.parse(await req.json()).name)));
export const DELETE = withAuth<{ id: string }>({ permission: "tables.manage" }, async ({ params }) => {
  await deleteZone(id(params.id));
  return Response.json({ ok: true });
});
