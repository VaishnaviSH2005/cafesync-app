import { z } from "zod";
import { staffOrderInput } from "@/schemas/order";
import { withAuth } from "@/server/auth/guard";
import { createStaffOrder, listOrders } from "@/server/owner/orders";

const q = z.object({
  scope: z.enum(["active", "today"]).optional(),
  status: z.enum(["PENDING_CONFIRMATION", "NEW", "PREPARING", "READY", "SERVED", "CANCELLED"]).optional(),
});

export const GET = withAuth({ permission: ["orders.view", "kds.use"] }, async ({ req }) =>
  Response.json({ orders: await listOrders(q.parse(Object.fromEntries(req.nextUrl.searchParams))) }, { headers: { "Cache-Control": "no-store" } }));

/** Staff taking an order for a table (waiter / cashier). */
export const POST = withAuth({ permission: "orders.manage" }, async ({ req, principal }) => {
  const { tableId, ...input } = staffOrderInput.parse(await req.json());
  return Response.json(await createStaffOrder(tableId, input, principal.name ?? "Staff"), { status: 201 });
});
