import { couponInput } from "@/schemas/billing";
import { withAuth } from "@/server/auth/guard";
import { listCoupons, saveCoupon } from "@/server/owner/billing";

export const GET = withAuth({ permission: ["billing.discount", "cafe.settings.manage"] }, async () => Response.json({ coupons: await listCoupons() }));
export const POST = withAuth({ permission: "billing.discount" }, async ({ req, principal }) => {
  // Creating a coupon hands out money, so it stays with owners and managers.
  if (principal.role === "STAFF") return Response.json({ error: { code: "forbidden", message: "Only the owner or a manager can create coupons" } }, { status: 403 });
  return Response.json(await saveCoupon(couponInput.parse(await req.json())), { status: 201 });
});
