import { z } from "zod";
import { couponInput } from "@/schemas/billing";
import { withAuth } from "@/server/auth/guard";
import { ApiError } from "@/server/http";
import { deleteCoupon, saveCoupon } from "@/server/owner/billing";

const ownersOnly = (role: string) => { if (role === "STAFF") throw ApiError.forbidden("Only the owner or a manager can change coupons"); };

export const PUT = withAuth<{ id: string }>({ permission: "billing.discount" }, async ({ req, params, principal }) => {
  ownersOnly(principal.role);
  return Response.json(await saveCoupon(couponInput.parse(await req.json()), z.uuid().parse(params.id)));
});
export const DELETE = withAuth<{ id: string }>({ permission: "billing.discount" }, async ({ params, principal }) => {
  ownersOnly(principal.role);
  await deleteCoupon(z.uuid().parse(params.id));
  return Response.json({ ok: true });
});
