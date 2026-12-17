import type { Metadata } from "next";
import { ACTION_PERMISSIONS, type OrderAction } from "@/lib/order-rules";
import { requirePage } from "@/server/auth/page-guard";
import { runWithTenant } from "@/server/db/context";
import { staffMenu } from "@/server/owner/order-menu";
import { listOrders, listServiceRequests, orderPhones } from "@/server/owner/orders";
import { listTables } from "@/server/owner/tables";
import { OrdersBoard } from "./orders-board";

export const metadata: Metadata = { title: "Orders" };
export const dynamic = "force-dynamic";

export default async function OrdersPage({ searchParams }: PageProps<"/dashboard/orders">) {
  const p = await requirePage({ permission: ["orders.view", "orders.manage"] });
  const scope = (await searchParams).scope === "today" ? "today" : "active";
  const canOrder = p.permissions.has("orders.manage");

  const data = await runWithTenant({ cafeId: p.cafeId!, actorType: "user", actorId: p.userId }, async () => {
    const orders = await listOrders({ scope });
    return {
    orders,
    phones: await orderPhones(orders.map((o) => o.id)),
    requests: await listServiceRequests(),
    tables: canOrder ? (await listTables()).tables.filter((t) => t.isActive).map((t) => ({ id: t.id, number: t.number, label: t.label })) : [],
    menu: canOrder ? await staffMenu() : [],
    };
  });

  const allowed = Object.fromEntries(
    (Object.keys(ACTION_PERMISSIONS) as OrderAction[]).map((a) => [a, ACTION_PERMISSIONS[a].some((perm) => p.permissions.has(perm as never))]),
  ) as Record<OrderAction, boolean>;

  return <OrdersBoard scope={scope} allowed={allowed} canOrder={canOrder} {...JSON.parse(JSON.stringify(data))} />;
}
