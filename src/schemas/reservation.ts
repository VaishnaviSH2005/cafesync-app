import { z } from "zod";
import { phone } from "./register";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** What a guest (or a staff member taking a phone booking) supplies. */
export const bookingInput = z.object({
  tableId: z.uuid(),
  guestName: z.string().trim().min(2, "Enter your name").max(60),
  guestPhone: phone,
  partySize: z.number().int().min(1).max(30),
  date,
  time,
  note: z.string().trim().max(200).optional().nullable().transform((v) => (v === undefined ? null : v ? v : null)),
});

export const publicBookingInput = bookingInput.extend({ code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code") });

export const reservationAction = z.object({
  action: z.enum(["confirm", "decline", "cancel", "seat", "complete", "no_show"]),
  reason: z.string().trim().min(3).max(200).optional(),
});

export const availabilityQuery = z.object({ date, time, party: z.coerce.number().int().min(1).max(30).default(2) });
