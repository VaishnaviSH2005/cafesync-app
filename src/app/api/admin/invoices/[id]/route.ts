import { z } from "zod";
import { invoiceAction } from "@/schemas/team";
import { actorFrom } from "@/server/http";
import { withAuth } from "@/server/auth/guard";
import { updateInvoice } from "@/server/platform/operations";

export const PATCH = withAuth<{ id: string }>({ platform: true }, async ({ req, params, principal }) => {
  await updateInvoice(z.uuid().parse(params.id), invoiceAction.parse(await req.json()).action, actorFrom(principal, req));
  return Response.json({ ok: true });
});
