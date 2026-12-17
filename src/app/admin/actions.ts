"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { startImpersonation, stopImpersonation } from "@/server/auth/impersonation";
import { getPrincipal } from "@/server/auth/guard";
import { requireSuperAdmin } from "@/server/platform/admin-guard";
import { bulkTransition, resetOwnerPassword, transitionCafe } from "@/server/platform/cafes";

const id = z.uuid();
const reason = z.string().trim().min(5).max(500);

type Simple = "approve" | "reactivate";
type WithReason = "reject" | "suspend";

export async function cafeAction(action: Simple | WithReason, formData: FormData) {
  const actor = await requireSuperAdmin();
  const cafeId = id.parse(formData.get("cafeId"));
  const why = action === "reject" || action === "suspend" ? reason.parse(formData.get("reason")) : undefined;
  await transitionCafe(cafeId, action, actor, why);
  revalidatePath("/admin", "layout");
}

export const approveCafe = cafeAction.bind(null, "approve");
export const reactivateCafe = cafeAction.bind(null, "reactivate");
export const rejectCafe = cafeAction.bind(null, "reject");
export const suspendCafe = cafeAction.bind(null, "suspend");

/** Bulk approve/suspend/reactivate/reject from the registry. */
export async function bulkCafeAction(action: Simple | WithReason, formData: FormData) {
  const actor = await requireSuperAdmin();
  const ids = z.array(id).min(1).max(100).parse(formData.getAll("ids"));
  const why = action === "reject" || action === "suspend" ? reason.parse(formData.get("reason")) : undefined;
  const result = await bulkTransition(ids, action, actor, why);
  revalidatePath("/admin", "layout");
  // Surface partial failures to the page via a query string flash.
  const qs = new URLSearchParams({ done: String(result.done.length), failed: String(result.failed.length) });
  if (result.failed[0]) qs.set("why", result.failed[0].error);
  redirect(`/admin/cafes?${qs}`);
}
export const bulkApprove = bulkCafeAction.bind(null, "approve");
export const bulkReactivate = bulkCafeAction.bind(null, "reactivate");
export const bulkReject = bulkCafeAction.bind(null, "reject");
export const bulkSuspend = bulkCafeAction.bind(null, "suspend");

/** Returns the temp password so the UI can show it once; it is never stored or logged. */
export async function resetPasswordAction(formData: FormData): Promise<{ tempPassword: string; ownerEmail: string }> {
  const actor = await requireSuperAdmin();
  return resetOwnerPassword(id.parse(formData.get("cafeId")), actor);
}

export async function impersonateAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  await startImpersonation(actor, id.parse(formData.get("cafeId")));
  redirect("/dashboard");
}

/** Exit "view as owner". Callable while impersonating (the real user is still the admin). */
export async function stopImpersonationAction() {
  const p = await getPrincipal();
  if (p?.impersonation) {
    await stopImpersonation({ userId: p.impersonation.byUserId });
    redirect(`/admin/cafes/${p.impersonation.cafeId}`);
  }
  redirect("/admin");
}
