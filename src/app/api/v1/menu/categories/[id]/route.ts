import { z } from "zod";
import { categoryPatch } from "@/schemas/menu";
import { withAuth } from "@/server/auth/guard";
import { ApiError } from "@/server/http";
import { deleteCategory, updateCategory } from "@/server/owner/menu";

const id = (v: string) => { const r = z.uuid().safeParse(v); if (!r.success) throw ApiError.notFound("Category not found"); return r.data; };

export const PATCH = withAuth<{ id: string }>({ permission: "menu.manage" }, async ({ req, params }) =>
  Response.json(await updateCategory(id(params.id), categoryPatch.parse(await req.json()))));
export const DELETE = withAuth<{ id: string }>({ permission: "menu.manage" }, async ({ params }) => {
  await deleteCategory(id(params.id));
  return Response.json({ ok: true });
});
