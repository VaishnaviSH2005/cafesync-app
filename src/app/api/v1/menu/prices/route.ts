import { priceChangeInput } from "@/schemas/menu";
import { staffFrom } from "@/server/activity";
import { withAuth } from "@/server/auth/guard";
import { changePrices } from "@/server/owner/menu-tools";

export const POST = withAuth({ permission: "menu.manage" }, async ({ req, principal }) =>
  Response.json(await changePrices(priceChangeInput.parse(await req.json()), staffFrom(principal))));
