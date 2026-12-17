import { z } from "zod";
import { AVAILABILITY_KEYS, itemPatch } from "@/schemas/menu";
import { withAuth } from "@/server/auth/guard";
import { ApiError } from "@/server/http";
import { deleteItem, updateItem } from "@/server/owner/menu";

const id = (v: string) => { const r = z.uuid().safeParse(v); if (!r.success) throw ApiError.notFound("Item not found"); return r.data; };

/**
 * Full edit needs `menu.manage`. Waiters and kitchen staff hold only `menu.availability`, which lets
 * them mark an item sold out / adjust stock — and nothing else.
 */
export const PATCH = withAuth<{ id: string }>({ permission: ["menu.manage", "menu.availability"] }, async ({ req, principal, params }) => {
  const body = itemPatch.parse(await req.json());
  if (!principal.permissions.has("menu.manage")) {
    const extra = Object.keys(body).filter((k) => !(AVAILABILITY_KEYS as readonly string[]).includes(k));
    if (extra.length) throw ApiError.forbidden("You can only mark items available or sold out");
  }
  return Response.json(await updateItem(id(params.id), body, principal.userId));
});
export const DELETE = withAuth<{ id: string }>({ permission: "menu.manage" }, async ({ params }) => {
  await deleteItem(id(params.id));
  return Response.json({ ok: true });
});
