import type { Metadata } from "next";
import { ACTION_PERMISSIONS, type OrderAction } from "@/lib/order-rules";
import { requirePage } from "@/server/auth/page-guard";
import { runWithTenant } from "@/server/db/context";
import { listOrders } from "@/server/owner/orders";
import { KdsBoard } from "./kds-board";

export const metadata: Metadata = { title: "Kitchen" };
export const dynamic = "force-dynamic";

export default async function KdsPage() {
  const p = await requirePage({ permission: ["kds.use", "orders.manage"] });
  const all = await runWithTenant({ cafeId: p.cafeId!, actorType: "user", actorId: p.userId }, () => listOrders({ scope: "active" }));
  // The kitchen only sees orders that have been accepted.
  const orders = all.filter((o) => o.status !== "PENDING_CONFIRMATION");
  const allowed = Object.fromEntries(
    (Object.keys(ACTION_PERMISSIONS) as OrderAction[]).map((a) => [a, ACTION_PERMISSIONS[a].some((perm) => p.permissions.has(perm as never))]),
  ) as Record<OrderAction, boolean>;
  return <KdsBoard orders={JSON.parse(JSON.stringify(orders))} allowed={allowed} />;
}
