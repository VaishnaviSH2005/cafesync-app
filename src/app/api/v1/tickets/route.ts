import { ticketInput } from "@/schemas/team";
import { withAuth } from "@/server/auth/guard";
import { createTicket, listTickets } from "@/server/owner/care";

export const GET = withAuth({ permission: "support.tickets" }, async () => Response.json({ tickets: await listTickets() }));
export const POST = withAuth({ permission: "support.tickets" }, async ({ req, principal }) => {
  const { subject, body } = ticketInput.parse(await req.json());
  return Response.json(await createTicket(principal.userId, subject, body), { status: 201 });
});
