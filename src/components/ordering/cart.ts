import { checkGroupSelection, lineTotal } from "@/lib/order-rules";
import type { PublicMenuItem } from "@/components/menu-view";

/** One line in a cart. Prices here are for DISPLAY only — the server recomputes everything. */
export interface CartLine {
  key: string;
  itemId: string;
  name: string;
  variantId?: string;
  variantName?: string;
  modifierIds: string[];
  modifierNames: string[];
  /** Per-unit price including the size and add-ons, in paise. */
  unitPaise: number;
  qty: number;
  note?: string;
}

export const lineKey = (itemId: string, variantId: string | undefined, modifierIds: string[], note?: string) =>
  [itemId, variantId ?? "", [...modifierIds].sort().join("+"), note ?? ""].join("|");

export const cartCount = (lines: CartLine[]) => lines.reduce((n, l) => n + l.qty, 0);
export const cartTotal = (lines: CartLine[]) => lines.reduce((n, l) => n + l.unitPaise * l.qty, 0);

/** Merge a line into the cart, adding to the quantity if the same customised dish is already there. */
export function addLine(lines: CartLine[], line: CartLine): CartLine[] {
  const i = lines.findIndex((l) => l.key === line.key);
  if (i < 0) return [...lines, line];
  return lines.map((l, k) => (k === i ? { ...l, qty: Math.min(20, l.qty + line.qty) } : l));
}

export const needsChoices = (item: PublicMenuItem) => item.variants.length > 0 || item.groups.length > 0;

/** Price + validation for the item dialog. */
export function priceSelection(item: PublicMenuItem, variantId: string | undefined, chosen: ReadonlySet<string>, qty: number) {
  const variant = item.variants.find((v) => v.id === variantId) ?? item.variants.find((v) => v.isDefault) ?? item.variants[0];
  const opts = item.groups.flatMap((g) => g.options).filter((o) => chosen.has(o.id));
  const { lineTotalPaise } = lineTotal(variant?.pricePaise ?? item.pricePaise, opts.map((o) => o.pricePaise), qty);
  const unitPaise = lineTotalPaise / qty;
  const problem = item.groups.map((g) => checkGroupSelection(g, g.options.filter((o) => chosen.has(o.id)).length)).find(Boolean) ?? null;
  return { variant, opts, unitPaise, totalPaise: lineTotalPaise, problem };
}
