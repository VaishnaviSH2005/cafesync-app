/**
 * Bill arithmetic as pure functions. All money is integer paise, all rates basis points, so the same
 * inputs always give the same bill — on the counter screen, the printed receipt and in the tests.
 */
import { percentOf, roundToRupee } from "@/lib/money";

export interface BillLine { lineTotalPaise: number; taxBps: number }
export type Discount = { type: "NONE" } | { type: "PERCENT"; value: number } | { type: "FLAT"; value: number };

export interface BillInput {
  lines: BillLine[];
  /** true = menu prices already contain GST. */
  gstInclusive: boolean;
  serviceChargeBps: number;
  discount?: Discount;
  /** Ceiling for a coupon's discount. */
  maxDiscountPaise?: number | null;
  tipPaise?: number;
}

export interface TaxRow { rateBps: number; taxable: number; cgst: number; sgst: number }

export interface BillTotals {
  subtotalPaise: number;
  discountPaise: number;
  serviceChargePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  roundOffPaise: number;
  tipPaise: number;
  totalPaise: number;
  taxBreakup: TaxRow[];
}

/** Split `amount` in proportion to `weights`; the parts always add back up to `amount` exactly. */
export function allocate(amount: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (sum <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (amount * w) / sum);
  const parts = exact.map(Math.floor);
  let left = amount - parts.reduce((s, p) => s + p, 0);
  const order = exact.map((e, i) => [e - parts[i], i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    parts[i]++;
    left--;
  }
  return parts;
}

export function discountAmount(subtotal: number, discount: Discount | undefined, cap?: number | null): number {
  if (!discount || discount.type === "NONE") return 0;
  const raw = discount.type === "PERCENT" ? percentOf(subtotal, Math.min(10_000, Math.max(0, discount.value))) : Math.max(0, discount.value);
  return Math.min(subtotal, cap != null ? Math.min(raw, cap) : raw);
}

export function computeBill(input: BillInput): BillTotals {
  const byRate = new Map<number, number>();
  for (const l of input.lines) byRate.set(l.taxBps, (byRate.get(l.taxBps) ?? 0) + l.lineTotalPaise);
  const rates = [...byRate.keys()].sort((a, b) => a - b);
  const gross = rates.map((r) => byRate.get(r)!);
  const subtotalPaise = gross.reduce((s, g) => s + g, 0);

  const discountPaise = discountAmount(subtotalPaise, input.discount, input.maxDiscountPaise);
  const net = allocate(discountPaise, gross).map((d, i) => gross[i] - d);

  // Value of the goods before tax, then the tax already inside them (inclusive) or on top (exclusive).
  const base = rates.map((r, i) => {
    if (!input.gstInclusive) return { taxable: net[i], tax: percentOf(net[i], r) };
    const taxable = Math.round((net[i] * 10_000) / (10_000 + r));
    return { taxable, tax: net[i] - taxable };
  });

  // Service charge is part of the value of supply, so it attracts GST at the same rates as the food.
  const serviceChargePaise = percentOf(base.reduce((s, b) => s + b.taxable, 0), input.serviceChargeBps);
  const charge = allocate(serviceChargePaise, base.map((b) => b.taxable));

  const taxBreakup: TaxRow[] = rates.map((rateBps, i) => {
    const tax = base[i].tax + percentOf(charge[i], rateBps);
    const cgst = Math.floor(tax / 2);
    return { rateBps, taxable: base[i].taxable + charge[i], cgst, sgst: tax - cgst };
  });
  const cgstPaise = taxBreakup.reduce((s, t) => s + t.cgst, 0);
  const sgstPaise = taxBreakup.reduce((s, t) => s + t.sgst, 0);
  const tipPaise = Math.max(0, input.tipPaise ?? 0);
  const before = taxBreakup.reduce((s, t) => s + t.taxable, 0) + cgstPaise + sgstPaise + tipPaise;
  const { total, roundOff } = roundToRupee(before);

  return { subtotalPaise, discountPaise, serviceChargePaise, cgstPaise, sgstPaise, roundOffPaise: roundOff, tipPaise, totalPaise: total, taxBreakup };
}

export interface CouponRule {
  isActive: boolean;
  minOrderPaise: number;
  validFrom: Date | null;
  validUntil: Date | null;
  usageLimit: number | null;
  usedCount: number;
}

/** Why a coupon can't be used right now, or null when it can. */
export function couponProblem(c: CouponRule, subtotalPaise: number, now = new Date()): string | null {
  if (!c.isActive) return "This coupon is switched off";
  if (c.validFrom && now < c.validFrom) return "This coupon isn't active yet";
  if (c.validUntil && now > c.validUntil) return "This coupon has expired";
  if (c.usageLimit != null && c.usedCount >= c.usageLimit) return "This coupon has been fully used";
  if (subtotalPaise < c.minOrderPaise) return `Needs a minimum order of ₹${(c.minOrderPaise / 100).toFixed(0)}`;
  return null;
}

/** A standard UPI intent link; any UPI app can open or scan it with the amount filled in. */
export function upiLink(a: { vpa: string; payee: string; amountPaise: number; note: string }): string {
  const q = [
    `pa=${encodeURIComponent(a.vpa).replace(/%40/g, "@")}`,
    `pn=${encodeURIComponent(a.payee.slice(0, 40))}`,
    `am=${(a.amountPaise / 100).toFixed(2)}`,
    "cu=INR",
    `tn=${encodeURIComponent(a.note.slice(0, 50))}`,
  ];
  return `upi://pay?${q.join("&")}`;
}
