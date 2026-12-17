import { reorderInput } from "@/schemas/menu";
import { withAuth } from "@/server/auth/guard";
import { reorder } from "@/server/owner/menu";

export const POST = withAuth({ permission: "menu.manage" }, async ({ req }) => {
  const { type, ids } = reorderInput.parse(await req.json());
  await reorder(type, ids);
  return Response.json({ ok: true });
});
