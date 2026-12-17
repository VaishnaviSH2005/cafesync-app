import { publicRoute } from "@/server/http";
import { razorpayWebhook } from "@/server/platform/guest-pay";

export const POST = publicRoute({ name: "rzp-webhook", limit: 300, windowSec: 60 }, async (req, ctx: RouteContext<"/api/public/webhooks/razorpay/[slug]">) => {
  const { slug } = await ctx.params;
  // The signature covers the exact bytes received, so read the raw text before parsing.
  return Response.json(await razorpayWebhook(slug, await req.text(), req.headers.get("x-razorpay-signature") ?? ""));
});
