import { withAuth } from "@/server/auth/guard";
import { listServiceRequests } from "@/server/owner/orders";

export const GET = withAuth({ permission: ["orders.view", "orders.manage"] }, async () =>
  Response.json({ requests: await listServiceRequests() }, { headers: { "Cache-Control": "no-store" } }));
