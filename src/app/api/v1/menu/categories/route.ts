import { categoryInput } from "@/schemas/menu";
import { withAuth } from "@/server/auth/guard";
import { createCategory } from "@/server/owner/menu";

export const POST = withAuth({ permission: "menu.manage" }, async ({ req }) =>
  Response.json(await createCategory(categoryInput.parse(await req.json())), { status: 201 }));
