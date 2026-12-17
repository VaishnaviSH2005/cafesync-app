import { modifierGroupInput } from "@/schemas/menu";
import { withAuth } from "@/server/auth/guard";
import { createGroup } from "@/server/owner/menu";

export const POST = withAuth({ permission: "menu.manage" }, async ({ req }) =>
  Response.json(await createGroup(modifierGroupInput.parse(await req.json())), { status: 201 }));
