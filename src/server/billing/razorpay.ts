import { createHmac } from "node:crypto";
import { ApiError } from "@/server/http";
import { open } from "@/server/security/secrets";
import { safeEqual } from "@/server/security/signed";

/**
 * The online payment gateway. Everything gateway-specific is in this file; to add another provider,
 * implement the same three functions and pick it in `gatewayFor`. Each café uses its OWN account,
 * so money goes straight to the café.
 */
export interface Gateway {
  publicKey: string;
  createOrder(a: { amountPaise: number; receipt: string }): Promise<{ id: string }>;
  verifyCheckout(orderId: string, paymentId: string, signature: string): boolean;
  verifyWebhook(rawBody: string, signature: string): boolean;
}

const sign = (data: string, secret: string) => createHmac("sha256", secret).update(data).digest("hex");

/** `settings.razorpay` holds the key id in the clear and the two secrets sealed. */
export function gatewayFor(settings: unknown): Gateway | null {
  const r = (settings as { razorpay?: { keyId?: string; keySecret?: string; webhookSecret?: string } } | null)?.razorpay;
  const secret = open(r?.keySecret);
  if (!r?.keyId || !secret) return null;
  const webhookSecret = open(r.webhookSecret);
  const base = process.env.RAZORPAY_API_BASE ?? "https://api.razorpay.com";

  return {
    publicKey: r.keyId,
    async createOrder({ amountPaise, receipt }) {
      const res = await fetch(`${base}/v1/orders`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Basic ${Buffer.from(`${r.keyId}:${secret}`).toString("base64")}` },
        body: JSON.stringify({ amount: amountPaise, currency: "INR", receipt }),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      const body = res?.ok ? ((await res.json().catch(() => null)) as { id?: string } | null) : null;
      if (!body?.id) throw new ApiError(502, "Online payment is unavailable right now. Please pay at the counter.", "gateway");
      return { id: body.id };
    },
    verifyCheckout: (orderId, paymentId, signature) => safeEqual(signature, sign(`${orderId}|${paymentId}`, secret)),
    verifyWebhook: (raw, signature) => !!webhookSecret && safeEqual(signature, sign(raw, webhookSecret)),
  };
}
