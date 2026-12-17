import { hasUpiAddon } from "@/lib/addons";
import { moduleOn } from "@/lib/modules";
import { cafeSettings, isOpenAt } from "@/lib/cafe-settings";
import { pairings } from "@/lib/pairings";
import { planState } from "@/lib/plan-rules";
import { currentSubscription } from "@/server/owner/plan";
import type { PlaceOrderInput } from "@/schemas/order";
import { queueKot, tryPrint } from "@/server/billing/print";
import { adminDb, db, tenantTx } from "@/server/db/client";
import { runWithTenant } from "@/server/db/context";
import { ApiError } from "@/server/http";
import { orderSelect, orderView, placeOrderCore } from "@/server/orders/core";
import { findPublicCafeByTableToken, publicMenu } from "@/server/platform/public-cafe";
import { publicUrl } from "@/server/storage";
import { distanceKm } from "./verification";

/** Resolve the QR token to a table, then run `fn` as an anonymous customer of that café. */
async function atTable<T>(token: string, fn: (t: NonNullable<Awaited<ReturnType<typeof findPublicCafeByTableToken>>>) => Promise<T>): Promise<T> {
  const table = await findPublicCafeByTableToken(token);
  if (!table) throw ApiError.notFound("This QR code isn't active");
  return runWithTenant({ cafeId: table.cafeId, actorType: "customer" }, () => fn(table));
}

const OPEN_SESSION = { status: { in: ["OPEN", "BILLING"] as ("OPEN" | "BILLING")[] } };

/** The platform can switch table ordering off, and a lapsed subscription does the same. */
async function platformAllowsOrdering(featureFlags: unknown) {
  if ((featureFlags as { ordering?: boolean } | null)?.ordering === false) return false;
  return planState(await currentSubscription()).state !== "expired";
}

/** Learned from this café's recent orders. */
async function menuPairings(cafeId: string) {
  const lines = await adminDb.orderItem.findMany({
    where: { cafeId, menuItemId: { not: null }, status: { not: "CANCELLED" } },
    orderBy: { createdAt: "desc" },
    take: 2000,
    select: { menuItemId: true, order: { select: { sessionId: true } } },
  });
  return pairings(lines.map((l) => ({ group: l.order.sessionId, itemId: l.menuItemId! })));
}

/** What a diner sees after scanning: the café, the table and the live menu. */
export async function scanTable(token: string) {
  const table = await findPublicCafeByTableToken(token);
  if (!table) throw ApiError.notFound("This QR code isn't active");
  const settings = cafeSettings(table.cafe.settings);
  const phoneRequired = settings.requirePhone && moduleOn(table.cafe.featureFlags, "guestPhone");
  const allowed = await runWithTenant({ cafeId: table.cafeId, actorType: "customer" }, () => platformAllowsOrdering(table.cafe.featureFlags));
  return {
    table: { number: table.number, label: table.label, zone: table.zone?.name ?? null },
    cafe: { name: table.cafe.name, slug: table.cafe.slug, tagline: table.cafe.tagline, logo: publicUrl(table.cafe.logoUrl), gstInclusive: table.cafe.gstInclusive, accent: table.cafe.accentColor },
    ordering: {
      enabled: settings.orderingEnabled && allowed && (!settings.hoursOnly || isOpenAt(table.cafe.openingHours)), autoAccept: settings.autoAcceptOrders, requirePhone: phoneRequired,
      minOrderPaise: settings.minOrderPaise, needsLocation: settings.geofence.enabled,
    },
    menu: await publicMenu(table.cafeId),
    pairings: await menuPairings(table.cafeId),
  };
}

export async function placeCustomerOrder(token: string, input: PlaceOrderInput) {
  return atTable(token, async (table) => {
    const settings = cafeSettings(table.cafe.settings);
    if (!settings.orderingEnabled || !(await platformAllowsOrdering(table.cafe.featureFlags))) throw ApiError.conflict("This café isn't taking orders from tables right now. Please ask the staff.");
    if (settings.hoursOnly && !isOpenAt(table.cafe.openingHours)) throw ApiError.conflict("The café is closed right now. Please order during opening hours.");
    if (moduleOn(table.cafe.featureFlags, "guestPhone") && settings.requirePhone && !input.guestPhone) throw ApiError.badRequest("Please enter your mobile number to order");
    if (settings.geofence.enabled && table.cafe.latitude != null && table.cafe.longitude != null) {
      if (!input.location) throw ApiError.badRequest("Please allow location access so we know you're at the café");
      const metres = distanceKm(table.cafe.latitude, table.cafe.longitude, input.location.lat, input.location.lng) * 1000;
      if (metres > settings.geofence.radiusM) throw ApiError.forbidden("You seem to be away from the café. Please ask the staff to take your order.");
    }
    if (input.visitId) {
      const stale = await db.tableSession.findFirst({ where: { id: input.visitId, tableId: table.id, status: "CLOSED" }, select: { id: true } });
      if (stale) throw ApiError.conflict("That bill has been settled. Please scan the QR code again to start a new order.");
    }

    const { orderId, replay } = await tenantTx(async (tx) => {
      // A bored kid with a phone shouldn't be able to bury the kitchen.
      const recent = await tx.order.count({ where: { source: "CUSTOMER", session: { tableId: table.id }, createdAt: { gt: new Date(Date.now() - 10 * 60_000) } } });
      if (recent >= 10) throw ApiError.tooMany(120);
      const placed = await placeOrderCore(tx, { tableId: table.id, input, source: "CUSTOMER", autoAccept: settings.autoAcceptOrders });
      if (placed.replay) return placed;

      const mine = await tx.order.findFirstOrThrow({ where: { id: placed.orderId }, select: { sessionId: true, subtotalPaise: true } });
      // The minimum applies to the first order of a visit; topping up with a coffee later is fine.
      if (settings.minOrderPaise && mine.subtotalPaise < settings.minOrderPaise && (await tx.order.count({ where: { sessionId: mine.sessionId } })) === 1) {
        throw ApiError.badRequest(`The minimum order here is ₹${(settings.minOrderPaise / 100).toFixed(0)}`);
      }
      if (input.guestPhone) {
        const known = await tx.customer.findFirst({ where: { phone: input.guestPhone }, select: { id: true } });
        const customer = known ?? (await tx.customer.create({ data: { phone: input.guestPhone, name: input.guestName ?? null }, select: { id: true } }));
        await tx.order.update({ where: { id: placed.orderId }, data: { customerId: customer.id } });
        await tx.tableSession.update({ where: { id: mine.sessionId }, data: { customerId: customer.id } });
      }
      return placed;
    });
    if (!replay) await tryPrint(() => queueKot(orderId));
    const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, select: orderSelect });
    return { order: orderView(order), replay };
  });
}

/** Everything ordered at this table during the current visit, plus any waiter/bill requests still open. */
export async function tableOrders(token: string) {
  return atTable(token, async (table) => {
    const [visit, orders, requests] = await Promise.all([
      db.tableSession.findFirst({ where: { tableId: table.id, ...OPEN_SESSION }, select: { id: true } }),
      db.order.findMany({ where: { session: { tableId: table.id, ...OPEN_SESSION } }, orderBy: { createdAt: "asc" }, select: orderSelect }),
      db.serviceRequest.findMany({ where: { tableId: table.id, resolvedAt: null }, select: { type: true } }),
    ]);
    const views = orders.map(orderView);
    return {
      visitId: visit?.id ?? null,
      orders: views,
      totalPaise: views.filter((o) => o.status !== "CANCELLED").reduce((s, o) => s + o.subtotalPaise, 0),
      requests: requests.map((r) => r.type),
    };
  });
}

export async function requestService(token: string, type: "CALL_WAITER" | "REQUEST_BILL" | "PAID_UPI") {
  return atTable(token, async (table) => {
    const existing = await db.serviceRequest.findFirst({ where: { tableId: table.id, type, resolvedAt: null }, select: { id: true } });
    if (existing) return { id: existing.id, alreadyRequested: true };
    const session = await db.tableSession.findFirst({ where: { tableId: table.id, ...OPEN_SESSION }, select: { id: true } });
    if (type === "PAID_UPI" && !hasUpiAddon(table.cafe.featureFlags)) throw ApiError.conflict("UPI payment isn't set up here. Please pay at the counter.");
    if (type === "PAID_UPI" && !session) throw ApiError.conflict("There's nothing to pay at this table");
    const r = await db.serviceRequest.create({ data: { tableId: table.id, type, sessionId: session?.id ?? null }, select: { id: true } });
    return { id: r.id, alreadyRequested: false };
  });
}

/** One star rating per visit, from the table it happened at, while it's still fresh. */
export async function leaveFeedback(token: string, input: { visitId: string; rating: number; comment: string | null }) {
  return atTable(token, async (table) => {
    const visit = await db.tableSession.findFirst({
      where: { id: input.visitId, tableId: table.id, openedAt: { gt: new Date(Date.now() - 24 * 3600_000) }, orders: { some: { status: { not: "CANCELLED" } } } },
      select: { id: true, customerId: true },
    });
    if (!visit) throw ApiError.notFound("We couldn't find that visit");
    if (await db.feedback.findFirst({ where: { sessionId: visit.id }, select: { id: true } })) throw ApiError.conflict("Thanks, you've already rated this visit");
    await db.feedback.create({ data: { sessionId: visit.id, customerId: visit.customerId, rating: input.rating, comment: input.comment } });
    return { ok: true };
  });
}

/** Changes whenever anything at this table's current visit changes — drives the guest's live updates. */
export async function tableVersion(token: string) {
  return atTable(token, async (table) => {
    const [agg, count, requests] = await Promise.all([
      db.order.aggregate({ where: { session: { tableId: table.id, ...OPEN_SESSION } }, _max: { updatedAt: true } }),
      db.order.count({ where: { session: { tableId: table.id, ...OPEN_SESSION } } }),
      db.serviceRequest.count({ where: { tableId: table.id, resolvedAt: null } }),
    ]);
    return `${count}:${agg._max.updatedAt?.getTime() ?? 0}:${requests}`;
  });
}
