import { z } from "zod";
import { passwordSchema } from "@/schemas/auth";
import { cafeStepSchema, legalStepSchema, opsStepSchema, ownerStepSchema, type RegistrationData } from "@/schemas/register";

/** What the wizard holds in memory: the autosaved data, plus fields that are never autosaved. */
export type FormValues = RegistrationData & { password: string; acceptTerms: boolean };

export const stepTitles = ["You", "Your café", "Legal", "Operations", "Review"] as const;

/** Client-side validation schema for each wizard step (index = step). */
export const stepSchemas = [
  ownerStepSchema.extend({ password: passwordSchema }),
  cafeStepSchema,
  legalStepSchema,
  opsStepSchema,
  z.object({ acceptTerms: z.literal(true, { error: "Please accept the terms to continue" }) }),
] as const;

export type UploadMap = Record<string, { key: string; fileName: string } | undefined>;
