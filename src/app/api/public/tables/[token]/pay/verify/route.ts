import { razorpayVerifyInput } from "@/schemas/billing";
import { publicRoute } from "@/server/http";
import { verifyOnlinePayment } from "@/server/platform/guest-pay";

export const POST = publicRoute({ name: "table-pay-verify", limit: 20, windowSec: 60 }, async (req, ctx: RouteContext<"/api/public/tables/[token]/pay/verify">) => {
  const { token } = await ctx.params;
  const b = razorpayVerifyInput.parse(await req.json());
  return Response.json(await verifyOnlinePayment(token, { orderId: b.razorpay_order_id, paymentId: b.razorpay_payment_id, signature: b.razorpay_signature }));
});
