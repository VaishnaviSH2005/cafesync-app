import { shiftInput } from "@/schemas/team";
import { withAuth } from "@/server/auth/guard";
import { endShift, myShift, startShift } from "@/server/owner/staff";

// Anyone who works here can clock in and out of their own shift.
export const GET = withAuth({}, async ({ principal }) => Response.json({ shift: await myShift(principal.userId) }));
export const POST = withAuth({}, async ({ req, principal }) => {
  const input = shiftInput.parse(await req.json());
  if (input.action === "start") await startShift(principal.userId, input.openingCashPaise);
  else await endShift(principal.userId, input.closingCashPaise, input.note);
  return Response.json({ shift: await myShift(principal.userId) });
});
