import QRCode from "qrcode";
import { upiDetails } from "@/lib/addons";
import { upiLink } from "@/lib/billing";
import { cafeSettings } from "@/lib/cafe-settings";
import { confirmOnlinePayment, OPEN_SESSION, priceSession, saveBillCore } from "@/server/billing/core";
import { queueBillPrint, tryPrint } from "@/server/billing/print";
import { buildReceipt } from "@/server/billing/receipt";
import { gatewayFor } from "@/server/billing/razorpay";
import { adminDb, db, tenantTx } from "@/server/db/client";
import { runWithTenant } from "@/server/db/context";
import { ApiError } from "@/server/http";
import { signToken, verifyToken } from "@/server/security/signed";
import { publicUrl } from "@/server/storage";
import { findPublicCafeByTableToken } from "./public-cafe";

/** The guest's side of the bill: see it, pay it from their phone, and view the receipt. */
async function atTable<T>(token: string, fn: (t: NonNullable<Awaited<ReturnType<typeof findPublicCafeByTableToken>>>) => Promise<T>): Promise<T> {
  const table = await findPublicCafeByTableToken(token);
  if (!table) throw ApiError.notFound("This QR code isn't active");
  return runWithTenant({ cafeId: table.cafeId, actorType: "customer" }, () => fn(table));
}

const openSession = (tableId: string) => db.tableSession.findFirst({ where: { tableId, status: { in: [...OPEN_SESSION] } }, select: { id: true } });
const onlineAllowed = (flags: unknown) => (flags as { onlinePayments?: boolean } | null)?.onlinePayments !== false;

/** The running bill including taxes — what the guest will actually be asked to pay. */
export async function guestBill(token: string) {
  return atTable(token, async (table) => {
    const session = await openSession(table.id);
    if (!session) return { bill: null };
    const p = await tenantTx((tx) => priceSession(tx, session.id));
    if (!p.items.length) return { bill: null };
    const settings = cafeSettings(table.cafe.settings);
    // Paying by UPI is the paid add-on; without it guests see neither the UPI ID nor the scanner.
    const payee = upiDetails(settings.billing, table.cafe.featureFlags);
    const paid = p.bill?.paidPaise ?? 0;
    const due = Math.max(0, p.totals.totalPaise - paid);
    const upi = payee.upiId && due > 0 ? upiLink({ vpa: payee.upiId, payee: table.cafe.name, amountPaise: due, note: `Table ${table.number}` }) : null;
    // The café's own scanner if they uploaded one, otherwise one made from their UPI ID with the amount in it.
    const own = due > 0 ? publicUrl(payee.upiQrKey) : null;
    return {
      bill: {
        ...p.totals,
        paidPaise: paid,
        duePaise: due,
        serviceChargeBps: table.cafe.serviceChargeBps,
        gstInclusive: table.cafe.gstInclusive,
        upi,
        upiId: upi ? payee.upiId : null,
        scanner: own ?? (upi ? await QRCode.toDataURL(upi, { margin: 1, width: 360 }) : null),
        ownScanner: !!own,
        online: onlineAllowed(table.cafe.featureFlags) && !!gatewayFor(table.cafe.settings),
      },
    };
  });
}

/** Start an online payment: freeze the bill and open a gateway order for what's due. */
export async function startOnlinePayment(token: string) {
  return atTable(token, async (table) => {
    const gateway = onlineAllowed(table.cafe.featureFlags) ? gatewayFor(table.cafe.settings) : null;
    if (!gateway) throw ApiError.conflict("Online payment isn't set up here. Please pay at the counter.");
    const session = await openSession(table.id);
    if (!session) throw ApiError.conflict("There's nothing to pay at this table");

    const bill = await tenantTx((tx) => saveBillCore(tx, session.id));
    const due = bill.totalPaise - bill.paidPaise;
    if (due <= 0) throw ApiError.conflict("This bill is already settled");

    const reuse = await db.payment.findFirst({ where: { billId: bill.id, status: "PENDING", amountPaise: due }, select: { providerRef: true } });
    const orderId = reuse?.providerRef ?? (await gateway.createOrder({ amountPaise: due, receipt: `bill-${bill.billNo}` })).id;
    if (!reuse) await db.payment.create({ data: { billId: bill.id, mode: "RAZORPAY", status: "PENDING", amountPaise: due, providerRef: orderId } });
    return { key: gateway.publicKey, orderId, amountPaise: due, name: table.cafe.name, billNo: bill.billNo };
  });
}

async function afterConfirm(billId: string) {
  const bill = await db.bill.findFirstOrThrow({ where: { id: billId }, select: { status: true } });
  if (bill.status === "PAID") await tryPrint(() => queueBillPrint(billId));
  return bill.status;
}

export const receiptToken = (cafeId: string, billId: string) => signToken({ b: billId, c: cafeId }, 90 * 86_400);

export async function verifyOnlinePayment(token: string, a: { orderId: string; paymentId: string; signature: string }) {
  return atTable(token, async (table) => {
    const gateway = gatewayFor(table.cafe.settings);
    if (!gateway?.verifyCheckout(a.orderId, a.paymentId, a.signature)) throw ApiError.badRequest("We couldn't verify that payment");
    const r = await tenantTx((tx) => confirmOnlinePayment(tx, a.orderId, a.paymentId));
    if (!r.matched) throw ApiError.notFound("Payment not found");
    const status = await afterConfirm(r.billId);
    return { status, receipt: `/receipt/${receiptToken(table.cafeId, r.billId)}` };
  });
}

/** Razorpay → us. Trusted only if the body's HMAC matches the café's webhook secret. */
export async function razorpayWebhook(slug: string, rawBody: string, signature: string) {
  const cafe = await adminDb.cafe.findFirst({ where: { slug, deletedAt: null }, select: { id: true, settings: true } });
  const gateway = cafe && gatewayFor(cafe.settings);
  if (!cafe || !gateway?.verifyWebhook(rawBody, signature)) throw ApiError.unauthorized("Bad signature");

  const event = JSON.parse(rawBody) as { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string } } } };
  const payment = event.payload?.payment?.entity;
  if (event.event !== "payment.captured" || !payment?.id || !payment.order_id) return { ignored: true };

  return runWithTenant({ cafeId: cafe.id, actorType: "customer" }, async () => {
    const r = await tenantTx((tx) => confirmOnlinePayment(tx, payment.order_id!, payment.id!));
    if (r.matched && !r.replay) await afterConfirm(r.billId);
    return { matched: r.matched, replay: r.matched ? r.replay : false };
  });
}

/** The shareable receipt link: the signed token is the only way in, and it names exactly one bill. */
export async function publicReceipt(token: string) {
  const claim = verifyToken<{ b: string; c: string }>(token);
  if (!claim) return null;
  return runWithTenant({ cafeId: claim.c, actorType: "customer" }, () => buildReceipt(claim.b)).catch(() => null);
}

/**
 * What became of a visit this phone was part of. The visit id is unguessable and only
 * handed to people who scanned the table, so it's enough to show them their receipt.
 */
export async function visitStatus(token: string, visitId: string) {
  return atTable(token, async (table) => {
    const visit = await db.tableSession.findFirst({
      where: { id: visitId, openedAt: { gt: new Date(Date.now() - 24 * 3600_000) } },
      select: { status: true, tableId: true, bill: { select: { id: true, status: true } }, feedback: { select: { id: true }, take: 1 } },
    });
    if (!visit) return { state: "gone" as const };
    if (visit.bill?.status === "PAID") {
      return { state: "settled" as const, receipt: `/receipt/${receiptToken(table.cafeId, visit.bill.id)}`, rated: visit.feedback.length > 0, canRate: visit.tableId === table.id };
    }
    return { state: visit.status === "CLOSED" ? ("gone" as const) : ("open" as const) };
  });
}
