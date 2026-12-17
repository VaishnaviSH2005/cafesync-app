"use server";

import { headers } from "next/headers";
import { AuthError } from "next-auth";
import { ZodError } from "zod";
import { signIn } from "@/server/auth";
import { ApiError, enforceRateLimit } from "@/server/http";
import { submitRegistration } from "@/server/platform/registration";

export interface SubmitResult {
  error: string;
  /** Wizard step that holds the problem, so the UI can jump there. */
  step?: number;
}

const STEP_OF: Record<string, number> = {
  ownerName: 0, ownerPhone: 0, ownerEmail: 0, password: 0,
  fssai: 2, gstin: 2, pan: 2, tradeLicenceKey: 2, idProofKey: 2,
  tableCount: 3, services: 3, gstInclusive: 3, serviceChargePct: 3, printerType: 3, acceptTerms: 4,
};

/** Create the café + owner from the completed wizard, sign the owner in and land on the status page. */
export async function submitRegistrationAction(values: unknown): Promise<SubmitResult> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  let email: string;
  let password: string;

  try {
    enforceRateLimit(`register:submit:${ip}`, 6, 3600);
    const res = await submitRegistration(values, { ip, userAgent: h.get("user-agent") ?? undefined });
    email = res.email;
    password = (values as { password: string }).password;
  } catch (e) {
    if (e instanceof ZodError) {
      const issue = e.issues[0];
      const field = String(issue?.path[0] ?? "");
      return { error: issue?.message ?? "Please check your details.", step: STEP_OF[field] ?? 1 };
    }
    if (e instanceof ApiError) return { error: e.message, step: e.status === 409 ? 0 : undefined };
    console.error("[register]", e);
    return { error: "Something went wrong while creating your account. Please try again." };
  }

  try {
    await signIn("credentials", { identifier: email, password, redirectTo: "/dashboard" });
  } catch (e) {
    if (e instanceof AuthError) return { error: "Your café was registered! Please sign in to track its status." };
    throw e; // the success redirect
  }
  return { error: "" };
}
