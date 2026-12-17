import { z } from "zod";
import { cafeStepSchema, legalStepSchema } from "./register";

/** Fields a rejected café may correct. Documents are optional replacements. */
export const resubmitSchema = cafeStepSchema
  .pick({ name: true, tagline: true, pincode: true, locality: true, landmark: true, addressLine: true, phones: true })
  .and(legalStepSchema.pick({ fssai: true, gstin: true, pan: true }))
  .and(z.object({ tradeLicenceKey: z.string().optional(), idProofKey: z.string().optional() }));
export type ResubmitInput = z.input<typeof resubmitSchema>;
