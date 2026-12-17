import { z } from "zod";
import { isEmailTaken } from "@/server/platform/registration";
import { publicRoute } from "@/server/http";

const body = z.object({ email: z.string().trim().toLowerCase().email() });

/** Lets step 1 tell the owner early that an email is taken. */
export const POST = publicRoute({ name: "check-email", limit: 30, windowSec: 600 }, async (req) => {
  const { email } = body.parse(await req.json());
  return Response.json({ emailTaken: await isEmailTaken(email) });
});
