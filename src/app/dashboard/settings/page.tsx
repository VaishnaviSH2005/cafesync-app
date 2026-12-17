import type { Metadata } from "next";
import { requirePage } from "@/server/auth/page-guard";
import { listPrinters } from "@/server/billing/print";
import { db } from "@/server/db/client";
import { runWithTenant } from "@/server/db/context";
import { listCoupons } from "@/server/owner/billing";
import { getSettings } from "@/server/owner/settings";
import { SettingsEditor } from "./editor";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const p = await requirePage({ permission: "cafe.settings.manage" });
  const data = await runWithTenant({ cafeId: p.cafeId!, actorType: "user", actorId: p.userId }, async () => ({
    settings: await getSettings(),
    printers: await listPrinters(),
    coupons: await listCoupons(),
    categories: await db.menuCategory.findMany({ where: { deletedAt: null }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
  }));
  return <SettingsEditor {...JSON.parse(JSON.stringify(data))} canPayments={p.permissions.has("cafe.billing.manage")} />;
}
