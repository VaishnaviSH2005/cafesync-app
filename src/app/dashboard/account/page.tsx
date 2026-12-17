import type { Metadata } from "next";
import { ToastProvider } from "@/components/ui/kit";
import { requirePage } from "@/server/auth/page-guard";
import { runWithTenant } from "@/server/db/context";
import { listTickets } from "@/server/owner/care";
import { planOverview } from "@/server/owner/plan";
import { platformContact } from "@/server/platform/contact";
import { Account } from "./account";

export const metadata: Metadata = { title: "Account & support" };
export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const p = await requirePage();
  const support = p.permissions.has("support.tickets");
  const data = await runWithTenant({ cafeId: p.cafeId!, actorType: "user", actorId: p.userId }, async () => ({
    plan: p.permissions.has("cafe.billing.manage") ? await planOverview() : null,
    tickets: support ? await listTickets() : null,
  }));
  return (
    <ToastProvider>
      <Account {...JSON.parse(JSON.stringify(data))} contact={await platformContact()} email={p.email} impersonating={!!p.impersonation} />
    </ToastProvider>
  );
}
