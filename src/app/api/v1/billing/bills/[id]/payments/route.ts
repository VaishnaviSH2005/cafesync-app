import { z } from "zod";
import { paymentInput } from "@/schemas/billing";
import { staffFrom } from "@/server/activity";
import { withAuth } from "@/server/auth/guard";
import { takePayment } from "@/server/owner/billing";

export const POST = withAuth<{ id: string }>({ permission: "billing.collect" }, async ({ req, params, principal }) => {
  const r = await takePayment(z.uuid().parse(params.id), paymentInput.parse(await req.json()), staffFrom(principal));
  return Response.json(r, { status: r.replay ? 200 : 201 });
});
