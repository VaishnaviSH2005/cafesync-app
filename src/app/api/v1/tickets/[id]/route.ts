import { z } from "zod";
import { ticketReply } from "@/schemas/team";
import { withAuth } from "@/server/auth/guard";
import { replyTicket } from "@/server/owner/care";

export const POST = withAuth<{ id: string }>({ permission: "support.tickets" }, async ({ req, params, principal }) => {
  await replyTicket(principal.userId, z.uuid().parse(params.id), ticketReply.parse(await req.json()).body);
  return Response.json({ ok: true }, { status: 201 });
});
