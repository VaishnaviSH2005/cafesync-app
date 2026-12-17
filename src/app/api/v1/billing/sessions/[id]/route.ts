import { z } from "zod";
import { billOptionsInput } from "@/schemas/billing";
import { staffFrom } from "@/server/activity";
import { withAuth } from "@/server/auth/guard";
import { billScreen, closeEmptySession, saveBill } from "@/server/owner/billing";

const id = z.uuid();
type P = { id: string };

export const GET = withAuth<P>({ permission: "billing.collect" }, async ({ params }) => Response.json(await billScreen(id.parse(params.id))));

/** Raise or update the bill for this table. */
export const PUT = withAuth<P>({ permission: "billing.collect" }, async ({ req, params, principal }) => {
  const input = billOptionsInput.parse(await req.json());
  return Response.json(await saveBill(id.parse(params.id), input, staffFrom(principal), principal.permissions.has("billing.discount")));
});

/** Free a table with nothing left to charge. */
export const DELETE = withAuth<P>({ permission: "billing.collect" }, async ({ params, principal }) => {
  await closeEmptySession(id.parse(params.id), staffFrom(principal));
  return Response.json({ ok: true });
});
