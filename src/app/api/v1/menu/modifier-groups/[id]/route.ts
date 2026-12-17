import { z } from "zod";
import { modifierGroupInput } from "@/schemas/menu";
import { withAuth } from "@/server/auth/guard";
import { ApiError } from "@/server/http";
import { deleteGroup, replaceGroup } from "@/server/owner/menu";

const id = (v: string) => { const r = z.uuid().safeParse(v); if (!r.success) throw ApiError.notFound("Add-on group not found"); return r.data; };

export const PUT = withAuth<{ id: string }>({ permission: "menu.manage" }, async ({ req, params }) =>
  Response.json(await replaceGroup(id(params.id), modifierGroupInput.parse(await req.json()))));
export const DELETE = withAuth<{ id: string }>({ permission: "menu.manage" }, async ({ params }) => {
  await deleteGroup(id(params.id));
  return Response.json({ ok: true });
});
