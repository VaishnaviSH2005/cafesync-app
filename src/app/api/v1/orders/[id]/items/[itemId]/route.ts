import { z } from "zod";
import { reasonInput } from "@/schemas/billing";
import { staffFrom } from "@/server/activity";
import { withAuth } from "@/server/auth/guard";
import { cancelOrderItem } from "@/server/owner/billing";
import { getOrder } from "@/server/owner/orders";

/** Remove one dish from a running order. */
export const DELETE = withAuth<{ id: string; itemId: string }>({ permission: "orders.cancel" }, async ({ req, params, principal }) => {
  const { reason } = reasonInput.parse(await req.json());
  const orderId = z.uuid().parse(params.id);
  await cancelOrderItem(orderId, z.uuid().parse(params.itemId), reason, staffFrom(principal));
  return Response.json(await getOrder(orderId));
});
