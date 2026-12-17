import { z } from "zod";
import { ACTION_PERMISSIONS } from "@/lib/order-rules";
import { orderActionInput } from "@/schemas/order";
import { withAuth } from "@/server/auth/guard";
import { canAny, type Permission } from "@/server/auth/permissions";
import { applyOrderAction, getOrder } from "@/server/owner/orders";
import { ApiError } from "@/server/http";

const id = z.uuid();

export const GET = withAuth<{ id: string }>({ permission: ["orders.view", "kds.use"] }, async ({ params }) =>
  Response.json(await getOrder(id.parse(params.id))));

/** Move an order along: accept → start → ready → serve, or cancel. Each action has its own permission. */
export const PATCH = withAuth<{ id: string }>({ permission: ["orders.manage", "kds.use", "orders.cancel"] }, async ({ req, params, principal }) => {
  const { action, reason } = orderActionInput.parse(await req.json());
  const needed = ACTION_PERMISSIONS[action] as readonly Permission[];
  if (!canAny({ role: principal.role, permissions: [...principal.permissions] }, needed)) throw ApiError.forbidden();
  return Response.json(await applyOrderAction(id.parse(params.id), action, reason));
});
