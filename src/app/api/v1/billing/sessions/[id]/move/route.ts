import { z } from "zod";
import { moveInput } from "@/schemas/billing";
import { staffFrom } from "@/server/activity";
import { withAuth } from "@/server/auth/guard";
import { moveSession } from "@/server/owner/billing";

export const POST = withAuth<{ id: string }>({ permission: "orders.manage" }, async ({ req, params, principal }) => {
  const { tableId } = moveInput.parse(await req.json());
  await moveSession(z.uuid().parse(params.id), tableId, staffFrom(principal));
  return Response.json({ ok: true });
});
