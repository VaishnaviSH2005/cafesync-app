import type { Metadata } from "next";
import { requirePage } from "@/server/auth/page-guard";
import { runWithTenant } from "@/server/db/context";
import { billingFloor } from "@/server/owner/billing";
import { BillingFloor } from "./floor";

export const metadata: Metadata = { title: "Billing" };
export const dynamic = "force-dynamic";

export default async function BillingPage() {
  const p = await requirePage({ permission: "billing.collect" });
  const data = await runWithTenant({ cafeId: p.cafeId!, actorType: "user", actorId: p.userId }, () => billingFloor());
  return <BillingFloor {...JSON.parse(JSON.stringify(data))} canVoid={p.role !== "STAFF"} />;
}
