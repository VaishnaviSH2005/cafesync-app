import type { Metadata } from "next";
import { ToastProvider } from "@/components/ui/kit";
import { requirePage } from "@/server/auth/page-guard";
import { runWithTenant } from "@/server/db/context";
import { listCustomers, listFeedback } from "@/server/owner/care";
import { Guests } from "./guests";

export const metadata: Metadata = { title: "Guests & reviews" };
export const dynamic = "force-dynamic";

export default async function GuestsPage({ searchParams }: PageProps<"/dashboard/guests">) {
  const p = await requirePage({ permission: ["customers.view", "feedback.reply"] });
  const { q } = await searchParams;
  const term = typeof q === "string" ? q.slice(0, 60) : "";
  const data = await runWithTenant({ cafeId: p.cafeId!, actorType: "user", actorId: p.userId }, async () => ({
    customers: p.permissions.has("customers.view") ? await listCustomers(term) : null,
    feedback: await listFeedback(),
  }));
  return (
    <ToastProvider>
      <Guests {...JSON.parse(JSON.stringify(data))} q={term} canReply={p.permissions.has("feedback.reply")} />
    </ToastProvider>
  );
}
