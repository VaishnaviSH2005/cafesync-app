import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { resolveServiceRequest } from "@/server/owner/orders";

/** "On my way" — marks a waiter/bill request as handled. */
export const PATCH = withAuth<{ id: string }>({ permission: ["orders.manage", "orders.view"] }, async ({ params }) =>
  Response.json(await resolveServiceRequest(z.uuid().parse(params.id))));
