import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { priceHistory } from "@/server/owner/menu-tools";

export const GET = withAuth<{ id: string }>({ permission: "menu.manage" }, async ({ params }) =>
  Response.json({ history: await priceHistory(z.uuid().parse(params.id)) }));
