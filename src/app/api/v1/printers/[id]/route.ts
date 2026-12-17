import { z } from "zod";
import { printerInput } from "@/schemas/billing";
import { withAuth } from "@/server/auth/guard";
import { deletePrinter, savePrinter } from "@/server/billing/print";

export const PUT = withAuth<{ id: string }>({ permission: "cafe.settings.manage" }, async ({ req, params }) =>
  Response.json(await savePrinter(printerInput.parse(await req.json()), z.uuid().parse(params.id))));
export const DELETE = withAuth<{ id: string }>({ permission: "cafe.settings.manage" }, async ({ params }) => {
  await deletePrinter(z.uuid().parse(params.id));
  return Response.json({ ok: true });
});
