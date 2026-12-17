import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { duplicateCategory } from "@/server/owner/menu-tools";

export const POST = withAuth<{ id: string }>({ permission: "menu.manage" }, async ({ params }) =>
  Response.json(await duplicateCategory(z.uuid().parse(params.id)), { status: 201 }));
