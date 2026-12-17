import { withAuth } from "@/server/auth/guard";
import { billingFloor } from "@/server/owner/billing";

export const GET = withAuth({ permission: "billing.collect" }, async () => Response.json(await billingFloor(), { headers: { "Cache-Control": "no-store" } }));
