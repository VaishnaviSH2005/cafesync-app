import { createHash, randomBytes } from "node:crypto";
import { cafeSettings, happyPercent, happyPrice, inWindow, parseSchedule } from "@/lib/cafe-settings";
import { checkGroupSelection, lineTotal } from "@/lib/order-rules";
import { nextNumber } from "@/server/billing/core";
import type { PlaceOrderInput } from "@/schemas/order";
import type { TenantTx } from "@/server/db/client";
import { ApiError } from "@/server/http";

/**
 * The one place orders are created — for guests scanning a table QR and for staff taking an order.
 * Runs inside a tenant transaction: prices, availability and add-on rules are all re-derived on the
 * server from the menu; the client only says WHAT it wants, never what it costs.
 */
export async function placeOrderCore(
  tx: TenantTx,
  a: { tableId: string; input: PlaceOrderInput; source: "CUSTOMER" | "STAFF"; autoAccept: boolean; placedByName?: string | null },
) {
  const { input } = a;

  // Retrying the same request returns the original order instead of creating a duplicate.
  if (input.idempotencyKey) {
    const prior = await tx.order.findFirst({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
    if (prior) return { orderId: prior.id, replay: true as const };
  }

  const itemIds = [...new Set(input.items.map((l) => l.itemId))];
  const menu = await tx.menuItem.findMany({
    where: { id: { in: itemIds }, deletedAt: null, category: { deletedAt: null, isActive: true } },
    include: { category: { select: { schedule: true } }, variants: true, modifierLinks: { include: { group: { include: { modifiers: true } } } } },
  });
  const cafe = await tx.cafe.findFirstOrThrow({ select: { settings: true } });
  const { happyHour } = cafeSettings(cafe.settings);
  const byId = new Map(menu.map((m) => [m.id, m]));

  const lines = input.items.map((l) => {
    const item = byId.get(l.itemId);
    if (!item) throw ApiError.conflict("An item in your order is no longer on the menu. Please refresh and try again.");
    if (!item.isAvailable) throw ApiError.conflict(`${item.name} is sold out right now`);
    const hours = parseSchedule(item.category.schedule);
    if (hours && !inWindow(hours)) throw ApiError.conflict(`${item.name} is served only from ${hours.from} to ${hours.to}`);

    let variant = null as (typeof item.variants)[number] | null;
    if (item.variants.length) {
      variant = l.variantId ? (item.variants.find((v) => v.id === l.variantId) ?? null) : (item.variants.find((v) => v.isDefault) ?? item.variants[0]);
      if (!variant) throw ApiError.badRequest(`Please choose a valid size for ${item.name}`);
    } else if (l.variantId) throw ApiError.badRequest(`${item.name} has no sizes`);

    if (new Set(l.modifierIds).size !== l.modifierIds.length) throw ApiError.badRequest("Duplicate add-ons selected");
    const groups = item.modifierLinks.map((m) => m.group);
    const chosen: { id: string; name: string; pricePaise: number }[] = [];
    for (const id of l.modifierIds) {
      const g = groups.find((gr) => gr.modifiers.some((m) => m.id === id));
      const mod = g?.modifiers.find((m) => m.id === id);
      if (!mod) throw ApiError.badRequest(`An add-on isn't available for ${item.name}`);
      if (!mod.isAvailable) throw ApiError.conflict(`“${mod.name}” is unavailable right now`);
      chosen.push({ id: mod.id, name: mod.name, pricePaise: mod.pricePaise });
    }
    for (const g of groups) {
      const n = chosen.filter((c) => g.modifiers.some((m) => m.id === c.id)).length;
      const problem = checkGroupSelection(g, n);
      if (problem) throw ApiError.badRequest(`${item.name}: ${problem}`);
    }

    const unit = happyPrice(variant?.pricePaise ?? item.pricePaise, happyPercent(happyHour, item.categoryId));
    const { modifiersPaise, lineTotalPaise } = lineTotal(unit, chosen.map((c) => c.pricePaise), l.quantity);
    return { item, variant, chosen, quantity: l.quantity, note: l.note, unit, modifiersPaise, lineTotalPaise };
  });

  // Stock-tracked items: take the stock atomically so two tables can't both get the last portion.
  const wanted = new Map<string, number>();
  for (const l of lines) wanted.set(l.item.id, (wanted.get(l.item.id) ?? 0) + l.quantity);
  for (const [id, qty] of wanted) {
    const item = byId.get(id)!;
    if (item.stockCount == null) continue;
    const r = await tx.menuItem.updateMany({ where: { id, stockCount: { gte: qty } }, data: { stockCount: { decrement: qty } } });
    if (r.count !== 1) throw ApiError.conflict(item.stockCount > 0 ? `Only ${item.stockCount} ${item.name} left` : `${item.name} is sold out right now`);
  }

  // One open session per table = one bill. Guests at the same table share it.
  const open = await tx.tableSession.findFirst({ where: { tableId: a.tableId, status: { in: ["OPEN", "BILLING"] } }, orderBy: { openedAt: "desc" } });
  if (open?.status === "BILLING") throw ApiError.conflict("The bill has been requested for this table. Please ask the staff to add more.");
  const session = open ?? (await tx.tableSession.create({ data: { tableId: a.tableId, tokenHash: createHash("sha256").update(randomBytes(16)).digest("hex") } }));

  const orderNo = await nextNumber(tx, "order");
  await tx.table.update({ where: { id: a.tableId }, data: { status: "OCCUPIED" } });

  const order = await tx.order.create({
    data: {
      sessionId: session.id,
      orderNo,
      status: a.autoAccept ? "NEW" : "PENDING_CONFIRMATION",
      source: a.source,
      placedByName: a.placedByName ?? input.guestName ?? null,
      note: input.note ?? null,
      subtotalPaise: lines.reduce((s, l) => s + l.lineTotalPaise, 0),
      idempotencyKey: input.idempotencyKey ?? null,
      items: {
        create: lines.map((l) => ({
          menuItemId: l.item.id,
          variantId: l.variant?.id ?? null,
          nameSnapshot: l.item.name,
          variantSnapshot: l.variant?.name ?? null,
          diet: l.item.diet,
          unitPricePaise: l.unit,
          modifiersPaise: l.modifiersPaise,
          taxBps: l.item.taxBps,
          quantity: l.quantity,
          lineTotalPaise: l.lineTotalPaise,
          note: l.note ?? null,
          station: l.item.station,
          modifiers: { create: l.chosen.map((c) => ({ modifierId: c.id, nameSnapshot: c.name, pricePaise: c.pricePaise })) },
        })),
      },
    },
    select: { id: true },
  });
  return { orderId: order.id, replay: false as const };
}

/** Shape shared by the guest tracker, the orders screen and the kitchen display. */
export const orderSelect = {
  id: true, orderNo: true, status: true, source: true, note: true, placedByName: true, cancelReason: true, subtotalPaise: true, createdAt: true, updatedAt: true,
  session: { select: { id: true, table: { select: { id: true, number: true, label: true } } } },
  items: {
    orderBy: { createdAt: "asc" as const },
    select: { id: true, nameSnapshot: true, variantSnapshot: true, diet: true, quantity: true, lineTotalPaise: true, note: true, station: true, status: true, modifiers: { select: { nameSnapshot: true } } },
  },
} as const;

type Row = {
  id: string; orderNo: number; status: string; source: string; note: string | null; placedByName: string | null; cancelReason: string | null; subtotalPaise: number; createdAt: Date; updatedAt: Date;
  session: { id: string; table: { id: string; number: number; label: string | null } };
  items: { id: string; nameSnapshot: string; variantSnapshot: string | null; diet: string; quantity: number; lineTotalPaise: number; note: string | null; station: string | null; status: string; modifiers: { nameSnapshot: string }[] }[];
};

export const orderView = (o: Row) => ({
  id: o.id, orderNo: o.orderNo, status: o.status, source: o.source, note: o.note, placedByName: o.placedByName, cancelReason: o.cancelReason,
  subtotalPaise: o.subtotalPaise, createdAt: o.createdAt.toISOString(), updatedAt: o.updatedAt.toISOString(),
  table: { id: o.session.table.id, number: o.session.table.number, label: o.session.table.label },
  items: o.items.map((i) => ({ id: i.id, name: i.nameSnapshot, variant: i.variantSnapshot, diet: i.diet, quantity: i.quantity, lineTotalPaise: i.lineTotalPaise, note: i.note, station: i.station, status: i.status, modifiers: i.modifiers.map((m) => m.nameSnapshot) })),
});
export type OrderView = ReturnType<typeof orderView>;
