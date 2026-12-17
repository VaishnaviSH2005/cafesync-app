import type { Metadata } from "next";
import { ToastProvider } from "@/components/ui/kit";
import { requirePage } from "@/server/auth/page-guard";
import { listInvoices, listPlans } from "@/server/platform/operations";
import { Plans } from "./plans";

export const metadata: Metadata = { title: "Plans & billing" };
export const dynamic = "force-dynamic";

export default async function PlansPage() {
  await requirePage({ roles: ["SUPER_ADMIN"] });
  const [plans, invoices] = await Promise.all([listPlans(), listInvoices()]);
  return <ToastProvider><Plans plans={plans} invoices={invoices} /></ToastProvider>;
}
