import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { reopenSession } from "@/server/owner/billing";

export const POST = withAuth<{ id: string }>({ permission: "billing.collect" }, async ({ params }) => {
  await reopenSession(z.uuid().parse(params.id));
  return Response.json({ ok: true });
});
