import { clientIp, publicRoute } from "@/server/http";
import { submitRegistration } from "@/server/platform/registration";

/** REST twin of the wizard's server action. Creates the PENDING café + owner from the verified draft. */
export const POST = publicRoute({ name: "register-submit", limit: 6, windowSec: 3600 }, async (req) => {
  const { cafeId, slug } = await submitRegistration(await req.json(), { ip: clientIp(req), userAgent: req.headers.get("user-agent") ?? undefined });
  return Response.json({ cafeId, slug, status: "PENDING" }, { status: 201 });
});
