import { ACTIVE_STATUSES, nextStatus, type OrderAction, type OrderStatus } from "@/lib/order-rules";
import { istDayRange, todayIST } from "@/lib/reservation-rules";
import type { PlaceOrderInput } from "@/schemas/order";
import { refreshBill } from "@/server/billing/core";
import { queueKot, tryPrint } from "@/server/billing/print";
import { db, tenantTx } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { orderSelect, orderView, placeOrderCore } from "@/server/orders/core";

const ITEM_STATUS: Record<OrderAction, "NEW" | "PREPARING" | "READY" | "SERVED" | "CANCELLED"> = {
  accept: "NEW", start: "PREPARING", ready: "READY", serve: "SERVED", cancel: "CANCELLED",
};

/** Orders for the staff screens. `active` = still being worked on; `today` = everything since midnight IST. */
export async function listOrders(opts: { scope?: "active" | "today"; status?: OrderStatus } = {}) {
  const today = istDayRange(todayIST())!;
  const rows = await db.order.findMany({
    where: {
      ...(opts.status ? { status: opts.status } : {}),
      ...(opts.scope === "today" ? { createdAt: { gte: today.from, lt: today.to } } : opts.scope === "active" || !opts.scope ? { status: opts.status ?? { in: [...ACTIVE_STATUSES] } } : {}),
    },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: orderSelect,
  });
  return rows.map(orderView);
}

/** Mobile numbers guests gave, by order id — for the staff orders screen only (guests never see each other's). */
export async function orderPhones(ids: string[]) {
  const rows = await db.order.findMany({ where: { id: { in: ids }, customerId: { not: null } }, select: { id: true, customer: { select: { phone: true } } } });
  return Object.fromEntries(rows.flatMap((r) => (r.customer ? [[r.id, r.customer.phone]] : [])));
}

export async function getOrder(id: string) {
  const o = await db.order.findUnique({ where: { id }, select: orderSelect });
  if (!o) throw ApiError.notFound("Order not found");
  return orderView(o);
}

/** Move an order along its lifecycle. The `from` status is part of the WHERE so two staff can't both win. */
export async function applyOrderAction(id: string, action: OrderAction, reason?: string) {
  await tenantTx(async (tx) => {
    const cur = await tx.order.findUnique({ where: { id }, select: { status: true, sessionId: true, session: { select: { bill: { select: { paidPaise: true } } } } } });
    if (!cur) throw ApiError.notFound("Order not found");
    const to = nextStatus(cur.status as OrderStatus, action);
    if (!to) throw ApiError.conflict(`This order is ${cur.status.replace("_", " ").toLowerCase()} and can't be moved that way`);

    if (action === "cancel" && (cur.session.bill?.paidPaise ?? 0) > 0) throw ApiError.conflict("Money has already been taken for this order. Void the bill instead.");

    const moved = await tx.order.updateMany({
      where: { id, status: cur.status },
      data: { status: to, ...(action === "cancel" ? { cancelReason: reason ?? null } : {}) },
    });
    if (moved.count !== 1) throw ApiError.conflict("Someone else just updated this order. Please refresh.");

    if (action === "cancel") {
      // Put tracked stock back so the dish can be sold again.
      const items = await tx.orderItem.findMany({ where: { orderId: id, status: { not: "CANCELLED" } }, select: { menuItemId: true, quantity: true } });
      for (const i of items) {
        if (!i.menuItemId) continue;
        await tx.menuItem.updateMany({ where: { id: i.menuItemId, stockCount: { not: null } }, data: { stockCount: { increment: i.quantity } } });
      }
    }
    await tx.orderItem.updateMany({ where: { orderId: id, status: { not: "CANCELLED" } }, data: { status: ITEM_STATUS[action] } });
    if (action === "cancel" || action === "accept") await refreshBill(tx, cur.sessionId);
  });
  if (action === "accept") await tryPrint(() => queueKot(id));
  return getOrder(id);
}

/** A waiter or cashier entering an order for a table. Goes straight to the kitchen. */
export async function createStaffOrder(tableId: string, input: PlaceOrderInput, staffName: string) {
  const table = await db.table.findFirst({ where: { id: tableId, deletedAt: null, isActive: true }, select: { id: true } });
  if (!table) throw ApiError.notFound("Table not found");
  const { orderId, replay } = await tenantTx((tx) => placeOrderCore(tx, { tableId, input, source: "STAFF", autoAccept: true, placedByName: staffName }));
  if (!replay) await tryPrint(() => queueKot(orderId));
  return getOrder(orderId);
}

// ── Waiter / bill requests ──────────────────────────────────────────────────
export async function listServiceRequests() {
  const rows = await db.serviceRequest.findMany({
    where: { resolvedAt: null }, orderBy: { createdAt: "asc" }, take: 100,
    include: { table: { select: { number: true, label: true } } },
  });
  return rows.map((r) => ({ id: r.id, type: r.type, createdAt: r.createdAt.toISOString(), table: { number: r.table.number, label: r.table.label } }));
}

export async function resolveServiceRequest(id: string) {
  const r = await db.serviceRequest.updateMany({ where: { id, resolvedAt: null }, data: { resolvedAt: new Date() } });
  if (r.count !== 1) throw ApiError.notFound("Request not found or already handled");
  return { id };
}

/**
 * A cheap fingerprint of "what the staff screens show". The live stream compares it every couple of
 * seconds and only tells the browser to refresh when it changes.
 */
export async function liveVersion() {
  const [orders, latest, requests] = await Promise.all([
    db.order.count({ where: { status: { in: [...ACTIVE_STATUSES] } } }),
    db.order.aggregate({ _max: { updatedAt: true, createdAt: true } }),
    db.serviceRequest.count({ where: { resolvedAt: null } }),
  ]);
  return `${orders}:${latest._max.updatedAt?.getTime() ?? 0}:${latest._max.createdAt?.getTime() ?? 0}:${requests}`;
}
