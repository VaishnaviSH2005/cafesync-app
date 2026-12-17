import { z } from "zod";
import { optionalPhone } from "@/schemas/billing";

const cleanText = (max: number) => z.string().trim().max(max).transform((v) => (v === "" ? undefined : v)).optional();

export const orderLineInput = z.object({
  itemId: z.uuid(),
  variantId: z.uuid().nullish().transform((v) => v ?? undefined),
  modifierIds: z.array(z.uuid()).max(20).default([]),
  quantity: z.number().int().min(1).max(20),
  note: cleanText(120),
});

export const placeOrderInput = z.object({
  items: z.array(orderLineInput).min(1, "Your order is empty").max(30),
  note: cleanText(200),
  guestName: cleanText(40),
  guestPhone: optionalPhone,
  /** The table visit this page belongs to, so a stale tab can't add to a settled bill. */
  visitId: z.uuid().optional(),
  location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional(),
  /** Makes "place order" safe to retry after a flaky connection. */
  idempotencyKey: z.string().min(8).max(64).regex(/^[\w-]+$/).optional(),
});
export type PlaceOrderInput = z.output<typeof placeOrderInput>;

export const staffOrderInput = placeOrderInput.extend({ tableId: z.uuid() });

export const orderActionInput = z.object({
  action: z.enum(["accept", "start", "ready", "serve", "cancel"]),
  reason: cleanText(200),
});

export const serviceRequestInput = z.object({ type: z.enum(["CALL_WAITER", "REQUEST_BILL", "PAID_UPI"]) });
