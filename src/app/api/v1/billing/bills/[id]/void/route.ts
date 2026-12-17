import { z } from "zod";
import { reasonInput } from "@/schemas/billing";
import { staffFrom } from "@/server/activity";
import { withAuth } from "@/server/auth/guard";
import { voidBill } from "@/server/owner/billing";

export const POST = withAuth<{ id: string }>({ permission: "billing.collect" }, async ({ req, params, principal }) => {
  const { reason } = reasonInput.parse(await req.json());
  await voidBill(z.uuid().parse(params.id), reason, staffFrom(principal));
  return Response.json({ ok: true });
});
