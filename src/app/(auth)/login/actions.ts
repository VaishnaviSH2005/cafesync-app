"use server";

import { AuthError } from "next-auth";
import { loginSchema } from "@/schemas/auth";
import { signIn } from "@/server/auth";

export interface LoginState {
  error?: string;
  identifier?: string;
}

/** Only same-site relative paths may be used as post-login destinations (prevents open redirects). */
function safeNext(value: FormDataEntryValue | null): string {
  const v = typeof value === "string" ? value : "";
  return v.startsWith("/") && !v.startsWith("//") && !v.includes("\\") ? v : "/";
}

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({ identifier: formData.get("identifier"), password: formData.get("password") });
  const identifier = String(formData.get("identifier") ?? "");
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your details", identifier };

  try {
    await signIn("credentials", { ...parsed.data, redirectTo: safeNext(formData.get("next")) });
  } catch (e) {
    if (e instanceof AuthError) {
      return { error: "That email/phone and password don't match, or the account isn't active.", identifier };
    }
    throw e; // the success redirect is thrown as an error by Next.js — let it through
  }
  return {};
}
