import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { pairPrinter } from "@/server/billing/print";

export const POST = withAuth<{ id: string }>({ permission: "cafe.settings.manage" }, async ({ params }) =>
  Response.json(await pairPrinter(z.uuid().parse(params.id)), { headers: { "Cache-Control": "no-store" } }));
