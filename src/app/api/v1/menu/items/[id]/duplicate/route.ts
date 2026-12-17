import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { duplicateItem } from "@/server/owner/menu-tools";

export const POST = withAuth<{ id: string }>({ permission: "menu.manage" }, async ({ params }) =>
  Response.json(await duplicateItem(z.uuid().parse(params.id)), { status: 201 }));
