import { itemInput } from "@/schemas/menu";
import { withAuth } from "@/server/auth/guard";
import { createItem } from "@/server/owner/menu";

export const POST = withAuth({ permission: "menu.manage" }, async ({ req, principal }) =>
  Response.json(await createItem(itemInput.parse(await req.json()), principal.userId), { status: 201 }));
