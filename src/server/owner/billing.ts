import type { z } from "zod";
import { upiDetails } from "@/lib/addons";
import { istDayRange, todayIST } from "@/lib/reservation-rules";
import { cafeSettings } from "@/lib/cafe-settings";
import type { billOptionsInput, CouponInput, paymentInput } from "@/schemas/billing";
import { logActivity, type Staff } from "@/server/activity";
import { closeSession, lockSession, OPEN_SESSION, priceSession, recordPayment, refreshBill, saveBillCore } from "@/server/billing/core";
import { queueBillPrint, tryPrint } from "@/server/billing/print";
import { buildReceipt, tableName } from "@/server/billing/receipt";
import { db, tenantTx } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { signToken } from "@/server/security/signed";
import { requireTenant } from "@/server/db/context";

/** A link the cashier can send the guest (WhatsApp) to view their bill. */
export const receiptPath = (billId: string) => `/receipt/${signToken({ b: billId, c: requireTenant().cafeId }, 90 * 86_400)}`;

/** Tables with guests right now, plus today's settled bills. */
export async function billingFloor() {
  const [sessions, tables] = await Promise.all([
    db.tableSession.findMany({
      where: { status: { in: [...OPEN_SESSION] } },
      orderBy: { openedAt: "asc" },
      include: {
        table: { select: { id: true, number: true, label: true } },
        bill: { select: { id: true, billNo: true, totalPaise: true, paidPaise: true } },
        orders: { select: { status: true, items: { where: { status: { not: "CANCELLED" } }, select: { lineTotalPaise: true, quantity: true } } } },
        requests: { where: { resolvedAt: null }, select: { type: true } },
      },
    }),
    db.table.findMany({ where: { deletedAt: null, isActive: true }, orderBy: { number: "asc" }, select: { id: true, number: true, label: true } }),
  ]);

  const open = sessions.map((s) => {
    const live = s.orders.filter((o) => o.status !== "CANCELLED");
    const items = live.flatMap((o) => o.items);
    return {
      id: s.id,
      table: { id: s.table.id, name: tableName(s.table) },
      openedAt: s.openedAt.toISOString(),
      status: s.status,
      items: items.reduce((n, i) => n + i.quantity, 0),
      runningPaise: items.reduce((n, i) => n + i.lineTotalPaise, 0),
      waiting: live.filter((o) => o.status === "PENDING_CONFIRMATION").length,
      wantsBill: s.requests.some((r) => r.type === "REQUEST_BILL"),
      saysPaid: s.requests.some((r) => r.type === "PAID_UPI"),
      bill: s.bill,
    };
  });
  const busy = new Set(sessions.map((s) => s.tableId));
  return { open, freeTables: tables.filter((t) => !busy.has(t.id)).map((t) => ({ id: t.id, name: tableName(t) })), bills: await listBills() };
}

export async function listBills(date = todayIST()) {
  const range = istDayRange(date);
  if (!range) throw ApiError.badRequest("Invalid date");
  const rows = await db.bill.findMany({
    where: { createdAt: { gte: range.from, lt: range.to }, status: { in: ["PAID", "VOID"] } },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { session: { include: { table: { select: { number: true, label: true } } } }, payments: { where: { status: { in: ["SUCCEEDED", "REFUNDED"] } }, select: { mode: true } } },
  });
  return rows.map((b) => ({
    id: b.id, billNo: b.billNo, status: b.status, totalPaise: b.totalPaise, table: tableName(b.session.table),
    modes: [...new Set(b.payments.map((p) => p.mode))], at: (b.paidAt ?? b.createdAt).toISOString(), customerName: b.customerName,
  }));
}

/** Everything the bill screen needs for one table visit. */
export async function billScreen(sessionId: string) {
  const session = await db.tableSession.findFirst({ where: { id: sessionId }, include: { table: { select: { id: true, number: true, label: true } } } });
  if (!session) throw ApiError.notFound("Table visit not found");
  const priced = await tenantTx((tx) => priceSession(tx, sessionId));
  const cafe = await db.cafe.findFirstOrThrow({ select: { gstInclusive: true, serviceChargeBps: true, settings: true, featureFlags: true } });
  const payments = priced.bill ? await db.payment.findMany({ where: { billId: priced.bill.id, status: "SUCCEEDED" }, orderBy: { createdAt: "asc" } }) : [];
  const pending = await db.order.count({ where: { sessionId, status: "PENDING_CONFIRMATION" } });

  return {
    session: { id: session.id, status: session.status, openedAt: session.openedAt.toISOString(), table: { id: session.table.id, name: tableName(session.table) } },
    items: priced.items.map((i) => ({
      id: i.id, orderId: i.order.id, orderNo: i.order.orderNo, name: i.nameSnapshot, qty: i.quantity, lineTotalPaise: i.lineTotalPaise,
      detail: [i.variantSnapshot, ...i.modifiers.map((m) => m.nameSnapshot)].filter(Boolean).join(", "),
    })),
    pendingOrders: pending,
    totals: priced.bill && priced.bill.status !== "OPEN" ? { ...priced.totals, totalPaise: priced.bill.totalPaise } : priced.totals,
    options: {
      discountType: priced.discountType, discountValue: priced.discountValue, couponCode: priced.coupon?.code ?? "",
      serviceChargeWaived: priced.waived, tipPaise: priced.totals.tipPaise,
      customerName: priced.bill?.customerName ?? "", customerPhone: priced.bill?.customerPhone ?? "",
    },
    gstInclusive: cafe.gstInclusive,
    serviceChargeBps: cafe.serviceChargeBps,
    upiId: upiDetails(cafeSettings(cafe.settings).billing, cafe.featureFlags).upiId,
    bill: priced.bill
      ? {
          id: priced.bill.id, billNo: priced.bill.billNo, status: priced.bill.status, totalPaise: priced.bill.totalPaise, paidPaise: priced.bill.paidPaise,
          receipt: receiptPath(priced.bill.id), payments: payments.map((p) => ({ id: p.id, mode: p.mode, amountPaise: p.amountPaise })),
        }
      : null,
  };
}

export async function saveBill(sessionId: string, input: z.output<typeof billOptionsInput>, staff: Staff, canDiscount: boolean) {
  const current = await db.bill.findFirst({ where: { sessionId }, include: { coupon: { select: { code: true } } } });
  // Discounts and waivers are money decisions; coupons are pre-approved by whoever created them.
  const changesDiscount =
    (input.discountType !== undefined && input.discountType !== (current?.coupon ? "NONE" : (current?.discountType ?? "NONE"))) ||
    (input.discountType !== "NONE" && input.discountValue !== undefined && !current?.coupon && input.discountValue !== (current?.discountValue ?? 0));
  if (changesDiscount && !canDiscount) throw ApiError.forbidden("You don't have permission to give discounts");

  const bill = await tenantTx(async (tx) => {
    const b = await saveBillCore(tx, sessionId, input);
    if (changesDiscount) await logActivity(staff, "bill.discount", "Bill", b.id, { billNo: b.billNo, discountPaise: b.discountPaise }, tx);
    return b;
  });
  return { id: bill.id, billNo: bill.billNo, totalPaise: bill.totalPaise, receipt: receiptPath(bill.id) };
}

/** Undo "raise bill" so the table can order again. Not possible once money has been taken. */
export async function reopenSession(sessionId: string) {
  await tenantTx(async (tx) => {
    await lockSession(tx, sessionId);
    const s = await tx.tableSession.findFirst({ where: { id: sessionId }, include: { bill: true } });
    if (!s) throw ApiError.notFound("Table visit not found");
    if (s.status === "CLOSED") throw ApiError.conflict("This visit is already closed");
    if (s.bill && s.bill.paidPaise > 0) throw ApiError.conflict("A payment has been taken on this bill, so it can't be reopened");
    if (s.bill) await tx.bill.delete({ where: { id: s.bill.id } });
    await tx.tableSession.update({ where: { id: sessionId }, data: { status: "OPEN" } });
    await tx.table.update({ where: { id: s.tableId }, data: { status: "OCCUPIED" } });
  });
}

/** Free a table where nothing is left to charge (everything was cancelled, or guests left early). */
export async function closeEmptySession(sessionId: string, staff: Staff) {
  await tenantTx(async (tx) => {
    await lockSession(tx, sessionId);
    const s = await tx.tableSession.findFirst({ where: { id: sessionId } });
    if (!s || s.status === "CLOSED") throw ApiError.notFound("Table visit not found");
    const chargeable = await tx.orderItem.count({ where: { status: { not: "CANCELLED" }, order: { sessionId, status: { not: "CANCELLED" } } } });
    if (chargeable) throw ApiError.conflict("This table still has items to bill. Cancel them or take payment.");
    await tx.bill.deleteMany({ where: { sessionId, paidPaise: 0 } });
    await closeSession(tx, sessionId);
    await logActivity(staff, "table.close_empty", "TableSession", sessionId, {}, tx);
  });
}

export async function moveSession(sessionId: string, tableId: string, staff: Staff) {
  await tenantTx(async (tx) => {
    await lockSession(tx, sessionId);
    const s = await tx.tableSession.findFirst({ where: { id: sessionId, status: { in: [...OPEN_SESSION] } } });
    if (!s) throw ApiError.notFound("Table visit not found");
    const target = await tx.table.findFirst({ where: { id: tableId, deletedAt: null, isActive: true } });
    if (!target) throw ApiError.badRequest("Choose a valid table");
    if (await tx.tableSession.count({ where: { tableId, status: { in: [...OPEN_SESSION] } } })) throw ApiError.conflict(`${tableName(target)} is occupied. Use merge instead.`);
    await tx.tableSession.update({ where: { id: sessionId }, data: { tableId } });
    await tx.serviceRequest.updateMany({ where: { tableId: s.tableId, resolvedAt: null }, data: { tableId } });
    await tx.order.updateMany({ where: { sessionId }, data: { updatedAt: new Date() } }); // wakes the live screens
    await tx.table.update({ where: { id: s.tableId }, data: { status: "FREE" } });
    await tx.table.update({ where: { id: tableId }, data: { status: s.status === "BILLING" ? "AWAITING_BILL" : "OCCUPIED" } });
    await logActivity(staff, "table.move", "TableSession", sessionId, { to: tableName(target) }, tx);
  });
}

/** Two parties sit together: fold one table's orders into the other's bill. */
export async function mergeSessions(fromId: string, intoId: string, staff: Staff) {
  if (fromId === intoId) throw ApiError.badRequest("Choose a different table");
  await tenantTx(async (tx) => {
    for (const id of [fromId, intoId].sort()) await lockSession(tx, id);
    const [from, into] = [
      await tx.tableSession.findFirst({ where: { id: fromId, status: { in: [...OPEN_SESSION] } }, include: { bill: true } }),
      await tx.tableSession.findFirst({ where: { id: intoId, status: { in: [...OPEN_SESSION] } } }),
    ];
    if (!from || !into) throw ApiError.notFound("Table visit not found");
    if (from.bill && from.bill.paidPaise > 0) throw ApiError.conflict("A payment has been taken on this table, so it can't be merged");
    if (from.bill) await tx.bill.delete({ where: { id: from.bill.id } });
    await tx.order.updateMany({ where: { sessionId: fromId }, data: { sessionId: intoId } });
    await tx.serviceRequest.updateMany({ where: { sessionId: fromId }, data: { sessionId: intoId, tableId: into.tableId } });
    await closeSession(tx, fromId);
    await refreshBill(tx, intoId);
    await logActivity(staff, "table.merge", "TableSession", intoId, { from: fromId }, tx);
  });
}

/** Remove one dish from a running order. */
export async function cancelOrderItem(orderId: string, itemId: string, reason: string, staff: Staff) {
  await tenantTx(async (tx) => {
    const order = await tx.order.findFirst({ where: { id: orderId }, select: { sessionId: true, orderNo: true } });
    if (!order) throw ApiError.notFound("Order not found");
    await lockSession(tx, order.sessionId);
    const session = await tx.tableSession.findFirstOrThrow({ where: { id: order.sessionId }, include: { bill: true } });
    if (session.status === "CLOSED" || (session.bill && session.bill.paidPaise > 0)) throw ApiError.conflict("Money has already been taken for this order");

    const item = await tx.orderItem.findFirst({ where: { id: itemId, orderId, status: { not: "CANCELLED" } } });
    if (!item) throw ApiError.notFound("Item not found");
    await tx.orderItem.update({ where: { id: itemId }, data: { status: "CANCELLED" } });
    if (item.menuItemId) await tx.menuItem.updateMany({ where: { id: item.menuItemId, stockCount: { not: null } }, data: { stockCount: { increment: item.quantity } } });

    const left = await tx.orderItem.findMany({ where: { orderId, status: { not: "CANCELLED" } }, select: { lineTotalPaise: true } });
    await tx.order.update({
      where: { id: orderId },
      data: { subtotalPaise: left.reduce((s, i) => s + i.lineTotalPaise, 0), ...(left.length ? {} : { status: "CANCELLED", cancelReason: reason }) },
    });
    await refreshBill(tx, order.sessionId);
    await logActivity(staff, "order.item_cancel", "Order", orderId, { orderNo: order.orderNo, item: item.nameSnapshot, qty: item.quantity, reason }, tx);
  });
}

export async function takePayment(billId: string, input: z.output<typeof paymentInput>, staff: Staff) {
  const result = await tenantTx((tx) => recordPayment(tx, billId, { ...input, meta: { byUserId: staff.userId, by: staff.name } }));
  if (result.status === "PAID" && !result.replay) {
    const cafe = await db.cafe.findFirstOrThrow({ select: { settings: true } });
    if (cafeSettings(cafe.settings).billing.autoPrintBill) await tryPrint(() => queueBillPrint(billId));
  }
  return { ...result, receipt: receiptPath(billId) };
}

export async function voidBill(billId: string, reason: string, staff: Staff) {
  if (staff.role !== "OWNER" && staff.role !== "MANAGER") throw ApiError.forbidden("Only the owner or a manager can void a bill");
  await tenantTx(async (tx) => {
    const bill = await tx.bill.findFirst({ where: { id: billId } });
    if (!bill) throw ApiError.notFound("Bill not found");
    await lockSession(tx, bill.sessionId);
    const moved = await tx.bill.updateMany({ where: { id: billId, status: "PAID" }, data: { status: "VOID", voidReason: reason } });
    if (!moved.count) throw ApiError.conflict("Only a paid bill can be voided");
    await tx.payment.updateMany({ where: { billId, status: "SUCCEEDED" }, data: { status: "REFUNDED" } });
    if (bill.couponId) await tx.coupon.updateMany({ where: { id: bill.couponId, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
    await logActivity(staff, "bill.void", "Bill", billId, { billNo: bill.billNo, totalPaise: bill.totalPaise, reason }, tx);
  });
}

export async function reprint(billId: string) {
  const receipt = await buildReceipt(billId);
  return { queued: await queueBillPrint(billId), billNo: receipt.billNo, receipt: receiptPath(billId) };
}

// ── Coupons ──
export async function listCoupons() {
  return db.coupon.findMany({ where: { deletedAt: null }, orderBy: { createdAt: "desc" } });
}

const couponData = (c: CouponInput) => ({
  code: c.code, type: c.type, value: c.value, minOrderPaise: c.minOrderPaise, maxDiscountPaise: c.maxDiscountPaise ?? null,
  // "Valid until 31 Dec" means to the end of that day in India.
  validUntil: c.validUntil ? istDayRange(c.validUntil)!.to : null,
  usageLimit: c.usageLimit ?? null, isActive: c.isActive,
});

export async function saveCoupon(input: CouponInput, id?: string) {
  const clash = await db.coupon.findFirst({ where: { code: input.code, deletedAt: null, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
  if (clash) throw ApiError.conflict(`You already have a coupon called ${input.code}`);
  if (!id) return db.coupon.create({ data: couponData(input) });
  const r = await db.coupon.updateMany({ where: { id, deletedAt: null }, data: couponData(input) });
  if (!r.count) throw ApiError.notFound("Coupon not found");
  return db.coupon.findFirstOrThrow({ where: { id } });
}

export async function deleteCoupon(id: string) {
  const r = await db.coupon.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date(), isActive: false } });
  if (!r.count) throw ApiError.notFound("Coupon not found");
}
