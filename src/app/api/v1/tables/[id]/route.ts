import { z } from "zod";
import { tablePatch } from "@/schemas/tables";
import { withAuth } from "@/server/auth/guard";
import { ApiError } from "@/server/http";
import { deleteTable, updateTable } from "@/server/owner/tables";

const id = (v: string) => { const r = z.uuid().safeParse(v); if (!r.success) throw ApiError.notFound("Table not found"); return r.data; };
export const PATCH = withAuth<{ id: string }>({ permission: "tables.manage" }, async ({ req, params }) =>
  Response.json(await updateTable(id(params.id), tablePatch.parse(await req.json()))));
export const DELETE = withAuth<{ id: string }>({ permission: "tables.manage" }, async ({ params }) => {
  await deleteTable(id(params.id));
  return Response.json({ ok: true });
});
