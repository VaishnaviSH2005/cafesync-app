import type { Metadata } from "next";
import { requirePage } from "@/server/auth/page-guard";
import { runWithTenant } from "@/server/db/context";
import { listTables } from "@/server/owner/tables";
import { TablesManager } from "./tables-manager";

export const metadata: Metadata = { title: "Tables & QR" };
export const dynamic = "force-dynamic";

export default async function TablesPage() {
  const p = await requirePage({ permission: "tables.manage" });
  const data = await runWithTenant({ cafeId: p.cafeId!, actorType: "user", actorId: p.userId }, () => listTables());
  return <TablesManager data={JSON.parse(JSON.stringify(data))} />;
}
