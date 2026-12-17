import { withAuth } from "@/server/auth/guard";
import { runWithTenant } from "@/server/db/context";
import { liveVersion } from "@/server/owner/orders";
import { sseResponse } from "@/server/realtime";

export const dynamic = "force-dynamic";

/** Tells the orders screen and kitchen display when to refresh. */
export const GET = withAuth({ permission: ["orders.view", "kds.use"] }, async ({ req, principal }) => {
  const ctx = { cafeId: principal.cafeId!, actorType: "user" as const, actorId: principal.userId };
  return sseResponse(req, () => runWithTenant(ctx, () => liveVersion()));
});
