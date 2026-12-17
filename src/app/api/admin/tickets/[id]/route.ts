import { z } from "zod";
import { ticketReply } from "@/schemas/team";
import { actorFrom } from "@/server/http";
import { withAuth } from "@/server/auth/guard";
import { answerTicket } from "@/server/platform/operations";

export const POST = withAuth<{ id: string }>({ platform: true }, async ({ req, params, principal }) => {
  const { body, status } = ticketReply.parse(await req.json());
  await answerTicket(z.uuid().parse(params.id), body, status, actorFrom(principal, req));
  return Response.json({ ok: true }, { status: 201 });
});
