"use server";

import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { getPrincipal } from "@/server/auth/guard";
import { ApiError } from "@/server/http";
import { resubmitCafe } from "@/server/platform/resubmit";

export interface ResubmitState {
  error?: string;
}

export async function resubmitAction(_prev: ResubmitState, fd: FormData): Promise<ResubmitState> {
  const p = await getPrincipal();
  if (!p || !p.cafeId || p.role !== "OWNER") return { error: "Only the café owner can resubmit." };
  const str = (k: string) => (String(fd.get(k) ?? "").trim() || undefined);
  try {
    await resubmitCafe(p.cafeId, { userId: p.userId, role: p.role }, {
      name: str("name"), tagline: str("tagline"), pincode: str("pincode"), locality: str("locality"),
      landmark: str("landmark"), addressLine: str("addressLine"),
      phones: fd.getAll("phones").map(String).filter((x) => x.trim()),
      fssai: str("fssai"), gstin: str("gstin"), pan: str("pan"),
      tradeLicenceKey: str("tradeLicenceKey"), idProofKey: str("idProofKey"),
    });
  } catch (e) {
    if (e instanceof ZodError) return { error: e.issues[0]?.message ?? "Please check your details." };
    if (e instanceof ApiError) return { error: e.message };
    console.error("[resubmit]", e);
    return { error: "Something went wrong. Please try again." };
  }
  redirect("/dashboard");
}
