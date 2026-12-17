import type { PaymentMode } from "@/generated/prisma/enums";
import { computeBill, couponProblem, type BillTotals, type Discount } from "@/lib/billing";
import { cafeSettings } from "@/lib/cafe-settings";
import { requireTenant } from "@/server/db/context";
import type { TenantTx } from "@/server/db/client";
import { ApiError } from "@/server/http";

/**
 * Money rules that must hold no matter who is asking — the cashier, the guest's phone or the
 * payment gateway's webhook. Every function here runs inside a tenant transaction.
 */

export const OPEN_SESSION = ["OPEN", "BILLING"] as const;

export async function nextNumber(tx: TenantTx, key: "order" | "bill"): Promise<number> {
  const { cafeId } = requireTenant();
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "Counter" ("cafeId", "key", "value") VALUES (${cafeId}::uuid, ${key}, 1)
    ON CONFLICT ("cafeId", "key") DO UPDATE SET "value" = "Counter"."value" + 1
    RETURNING "value"`;
  return rows[0].value;
}

/** Serialise everything that touches one table visit (two cashiers, a webhook and a cashier…). */
export async function lockSession(tx: TenantTx, sessionId: string) {
  await tx.$queryRaw`SELECT "id" FROM "TableSession" WHERE "id" = ${sessionId}::uuid FOR UPDATE`;
}

/** Items that will actually be charged for this visit. */
export async function billableItems(tx: TenantTx, sessionId: string) {
  return tx.orderItem.findMany({
    where: { status: { not: "CANCELLED" }, order: { sessionId, status: { notIn: ["CANCELLED", "PENDING_CONFIRMATION"] } } },
    orderBy: { createdAt: "asc" },
    include: { modifiers: { select: { nameSnapshot: true } }, order: { select: { orderNo: true, id: true } } },
  });
}

export interface BillOptions {
  discountType?: "NONE" | "PERCENT" | "FLAT";
  /** Basis points for PERCENT, paise for FLAT. */
  discountValue?: number;
  /** "" removes the coupon; undefined keeps whatever is on the bill. */
  couponCode?: string;
  tipPaise?: number;
  serviceChargeWaived?: boolean;
  customerName?: string | null;
  customerPhone?: string | null;
}

/** Work out the numbers for a visit without writing anything. */
export async function priceSession(tx: TenantTx, sessionId: string, opts: BillOptions = {}) {
  const [cafe, bill, items] = [
    await tx.cafe.findFirstOrThrow({ select: { gstInclusive: true, serviceChargeBps: true } }),
    await tx.bill.findFirst({ where: { sessionId }, include: { coupon: true } }),
    await billableItems(tx, sessionId),
  ];
  const tipPaise = opts.tipPaise ?? bill?.tipPaise ?? 0;
  const waived = opts.serviceChargeWaived ?? bill?.serviceChargeWaived ?? false;
  const subtotal = items.reduce((s, i) => s + i.lineTotalPaise, 0);

  let coupon = bill?.coupon ?? null;
  if (opts.couponCode !== undefined) {
    const code = opts.couponCode.trim().toUpperCase();
    coupon = code ? await tx.coupon.findFirst({ where: { code, deletedAt: null } }) : null;
    if (code && !coupon) throw ApiError.badRequest("That coupon code doesn't exist");
    if (coupon) {
      const problem = couponProblem(coupon, subtotal);
      if (problem) throw ApiError.conflict(problem);
    }
  }

  const discountType = coupon ? coupon.type : (opts.discountType ?? bill?.discountType ?? "NONE");
  const discountValue = coupon ? coupon.value : (opts.discountValue ?? bill?.discountValue ?? 0);
  // A coupon below its minimum (items were removed after applying it) simply stops discounting.
  const couponStillOk = !coupon || subtotal >= coupon.minOrderPaise;
  const discount: Discount = !couponStillOk || discountType === "NONE" ? { type: "NONE" } : { type: discountType, value: discountValue };

  const totals = computeBill({
    lines: items.map((i) => ({ lineTotalPaise: i.lineTotalPaise, taxBps: i.taxBps })),
    gstInclusive: cafe.gstInclusive,
    serviceChargeBps: waived ? 0 : cafe.serviceChargeBps,
    discount,
    maxDiscountPaise: coupon?.maxDiscountPaise,
    tipPaise,
  });
  return { bill, items, coupon, totals, discountType: discount.type, discountValue: discount.type === "NONE" ? 0 : discountValue, waived };
}

const columns = (t: BillTotals) => ({
  subtotalPaise: t.subtotalPaise, discountPaise: t.discountPaise, serviceChargePaise: t.serviceChargePaise, cgstPaise: t.cgstPaise,
  sgstPaise: t.sgstPaise, roundOffPaise: t.roundOffPaise, tipPaise: t.tipPaise, totalPaise: t.totalPaise, taxBreakup: t.taxBreakup as object,
});

/** Create or refresh the bill for a visit. Raising a bill stops new orders for the table. */
export async function saveBillCore(tx: TenantTx, sessionId: string, opts: BillOptions = {}) {
  await lockSession(tx, sessionId);
  const session = await tx.tableSession.findFirst({ where: { id: sessionId }, select: { id: true, status: true, tableId: true } });
  if (!session) throw ApiError.notFound("Table visit not found");
  if (session.status === "CLOSED") throw ApiError.conflict("This visit is already closed");
  const waiting = await tx.order.count({ where: { sessionId, status: "PENDING_CONFIRMATION" } });
  if (waiting) throw ApiError.conflict("Accept or cancel the orders still waiting for confirmation first");

  const p = await priceSession(tx, sessionId, opts);
  if (p.items.length === 0) throw ApiError.conflict("There is nothing to bill on this table");
  if (p.bill && p.bill.paidPaise > p.totals.totalPaise) throw ApiError.conflict("More has already been paid than this new total");

  const data = {
    ...columns(p.totals),
    discountType: p.discountType,
    discountValue: p.discountValue,
    couponId: p.coupon?.id ?? null,
    serviceChargeWaived: p.waived,
    ...(opts.customerName !== undefined ? { customerName: opts.customerName } : {}),
    ...(opts.customerPhone !== undefined ? { customerPhone: opts.customerPhone } : {}),
  };
  const bill = p.bill
    ? await tx.bill.update({ where: { id: p.bill.id }, data })
    : await tx.bill.create({ data: { ...data, sessionId, billNo: await nextNumber(tx, "bill") } });

  await tx.tableSession.update({ where: { id: sessionId }, data: { status: "BILLING" } });
  await tx.table.update({ where: { id: session.tableId }, data: { status: "AWAITING_BILL" } });
  return bill;
}

/** After items change, keep an existing (unpaid) bill in step with them. */
export async function refreshBill(tx: TenantTx, sessionId: string) {
  const bill = await tx.bill.findFirst({ where: { sessionId } });
  if (!bill) return;
  const p = await priceSession(tx, sessionId);
  if (p.items.length === 0) {
    await tx.bill.delete({ where: { id: bill.id } });
    await tx.tableSession.update({ where: { id: sessionId }, data: { status: "OPEN" } });
    return;
  }
  await tx.bill.update({ where: { id: bill.id }, data: columns(p.totals) });
}

/** Close the visit: the table is free again and the next scan starts a fresh bill. */
export async function closeSession(tx: TenantTx, sessionId: string) {
  const s = await tx.tableSession.update({ where: { id: sessionId }, data: { status: "CLOSED", closedAt: new Date() }, select: { tableId: true } });
  await tx.table.update({ where: { id: s.tableId }, data: { status: "FREE" } });
  await tx.serviceRequest.updateMany({ where: { tableId: s.tableId, resolvedAt: null }, data: { resolvedAt: new Date() } });
}

async function settle(tx: TenantTx, billId: string) {
  const bill = await tx.bill.findFirstOrThrow({ where: { id: billId } });
  await tx.bill.update({ where: { id: billId }, data: { status: "PAID", paidAt: new Date() } });
  if (bill.couponId) await tx.coupon.update({ where: { id: bill.couponId }, data: { usedCount: { increment: 1 } } });

  // The number the cashier typed wins; otherwise whoever ordered from their phone.
  const session = await tx.tableSession.findFirstOrThrow({ where: { id: bill.sessionId }, select: { customerId: true } });
  let customerId = session.customerId;
  if (bill.customerPhone) {
    const known = await tx.customer.findFirst({ where: { phone: bill.customerPhone }, select: { id: true } });
    customerId = known?.id ?? (await tx.customer.create({ data: { phone: bill.customerPhone, name: bill.customerName }, select: { id: true } })).id;
    await tx.tableSession.update({ where: { id: bill.sessionId }, data: { customerId } });
  }
  if (customerId) {
    const cafe = await tx.cafe.findFirstOrThrow({ select: { settings: true } });
    const points = Math.floor(bill.totalPaise / 10_000) * cafeSettings(cafe.settings).billing.pointsPer100;
    await tx.customer.update({ where: { id: customerId }, data: { visits: { increment: 1 }, loyaltyPoints: { increment: points }, lastVisitAt: new Date(), ...(bill.customerName ? { name: bill.customerName } : {}) } });
  }
  await closeSession(tx, bill.sessionId);
}

export interface PaymentInput {
  mode: PaymentMode;
  amountPaise: number;
  idempotencyKey?: string;
  reference?: string | null;
  meta?: Record<string, unknown>;
}

/** Record money received against a bill; the visit closes by itself once the total is covered. */
export async function recordPayment(tx: TenantTx, billId: string, input: PaymentInput) {
  const found = await tx.bill.findFirst({ where: { id: billId }, select: { sessionId: true } });
  if (!found) throw ApiError.notFound("Bill not found");
  await lockSession(tx, found.sessionId);
  const bill = await tx.bill.findFirstOrThrow({ where: { id: billId } });

  if (input.idempotencyKey) {
    const prior = await tx.payment.findFirst({ where: { idempotencyKey: input.idempotencyKey } });
    if (prior) return { replay: true, billId, status: bill.status, paidPaise: bill.paidPaise, duePaise: Math.max(0, bill.totalPaise - bill.paidPaise) };
  }
  if (bill.status !== "OPEN") throw ApiError.conflict(bill.status === "PAID" ? "This bill is already paid" : "This bill was voided");

  const due = bill.totalPaise - bill.paidPaise;
  if (due > 0) {
    if (input.amountPaise <= 0) throw ApiError.badRequest("Enter the amount received");
    if (input.amountPaise > due) throw ApiError.conflict(`Only ₹${(due / 100).toFixed(2)} is due on this bill`);
    await tx.payment.create({
      data: {
        billId, mode: input.mode, status: "SUCCEEDED", amountPaise: input.amountPaise,
        idempotencyKey: input.idempotencyKey ?? null, providerRef: null, meta: { ...input.meta, reference: input.reference ?? undefined },
      },
    });
  }
  const paid = bill.paidPaise + Math.max(0, Math.min(input.amountPaise, due));
  await tx.bill.update({ where: { id: billId }, data: { paidPaise: paid } });
  const done = paid >= bill.totalPaise;
  if (done) await settle(tx, billId);
  return { replay: false, billId, status: done ? ("PAID" as const) : ("OPEN" as const), paidPaise: paid, duePaise: Math.max(0, bill.totalPaise - paid) };
}

/**
 * The gateway confirms an online payment we started earlier (stored as a PENDING payment).
 * Safe to call any number of times: the checkout callback and the webhook both land here.
 */
export async function confirmOnlinePayment(tx: TenantTx, gatewayOrderId: string, gatewayPaymentId: string) {
  const pending = await tx.payment.findFirst({ where: { providerRef: gatewayOrderId }, select: { id: true, billId: true, bill: { select: { sessionId: true } } } });
  if (!pending) return { matched: false as const };
  await lockSession(tx, pending.bill.sessionId);
  const payment = await tx.payment.findFirstOrThrow({ where: { id: pending.id } });
  if (payment.status === "SUCCEEDED") return { matched: true as const, replay: true, billId: payment.billId };

  const bill = await tx.bill.findFirstOrThrow({ where: { id: payment.billId } });
  const overpaid = bill.status !== "OPEN" || bill.paidPaise + payment.amountPaise > bill.totalPaise;
  await tx.payment.update({ where: { id: payment.id }, data: { status: "SUCCEEDED", meta: { gatewayPaymentId, ...(overpaid ? { overpaid: true } : {}) } } });
  if (bill.status === "OPEN") {
    const paid = bill.paidPaise + payment.amountPaise;
    await tx.bill.update({ where: { id: bill.id }, data: { paidPaise: paid } });
    if (paid >= bill.totalPaise) await settle(tx, bill.id);
  }
  return { matched: true as const, replay: false, billId: bill.id, overpaid };
}
