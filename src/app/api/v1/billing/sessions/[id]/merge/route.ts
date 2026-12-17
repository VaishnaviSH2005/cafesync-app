import { z } from "zod";
import { mergeInput } from "@/schemas/billing";
import { staffFrom } from "@/server/activity";
import { withAuth } from "@/server/auth/guard";
import { mergeSessions } from "@/server/owner/billing";

export const POST = withAuth<{ id: string }>({ permission: "orders.manage" }, async ({ req, params, principal }) => {
  const { intoSessionId } = mergeInput.parse(await req.json());
  await mergeSessions(z.uuid().parse(params.id), intoSessionId, staffFrom(principal));
  return Response.json({ ok: true });
});
