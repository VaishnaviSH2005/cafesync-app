import { withAuth } from "@/server/auth/guard";
import { menuTree } from "@/server/owner/menu";

export const GET = withAuth({ permission: ["menu.manage", "menu.availability", "orders.view"] }, async () => Response.json(await menuTree()));
