import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/server/db/client";
import { runWithTenant } from "@/server/db/context";
import { requirePage } from "@/server/auth/page-guard";
import { ResubmitForm } from "./form";

export const metadata: Metadata = { title: "Fix & resubmit" };

export default async function ResubmitPage() {
  const p = await requirePage();
  if (p.role !== "OWNER" || !p.cafeId) redirect("/dashboard");
  const cafe = await runWithTenant({ cafeId: p.cafeId, actorType: "user", actorId: p.userId }, async () => await db.cafe.findFirst());
  if (!cafe || cafe.status !== "REJECTED") redirect("/dashboard");

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link href="/dashboard" className="text-sm font-semibold text-primary hover:underline">← Back</Link>
      <h1 className="font-serif text-4xl font-semibold">Fix & resubmit</h1>
      <p className="rounded-xl border border-cherry-200 bg-cherry-50 p-4 text-[15px] text-cherry-900">
        <b>What our team said:</b> {cafe.statusReason}
      </p>
      <div className="rounded-2xl border bg-card p-6 shadow-card sm:p-8">
        <ResubmitForm d={{
          name: cafe.name, tagline: cafe.tagline ?? "", addressLine: cafe.addressLine ?? "", locality: cafe.locality ?? "",
          landmark: cafe.landmark ?? "", pincode: cafe.pincode ?? "", phones: cafe.phones, fssai: cafe.fssai ?? "", gstin: cafe.gstin ?? "", pan: cafe.pan ?? "",
        }} />
      </div>
    </div>
  );
}
