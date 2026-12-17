/** Money helpers. All amounts are integer paise; percentages are integer basis points. */

export type Paise = number;

export function rupeesToPaise(rupees: number | string): Paise {
  const n = typeof rupees === "string" ? Number(rupees) : rupees;
  if (!Number.isFinite(n)) throw new RangeError("Invalid rupee amount");
  return Math.round(n * 100);
}

export function paiseToRupees(p: Paise): number {
  return p / 100;
}

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });
const inrWhole = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

/** ₹1,234.50 — or ₹1,234 when `compact` and the amount is whole. */
export function formatINR(p: Paise, opts: { compact?: boolean } = {}): string {
  if (opts.compact && p % 100 === 0) return inrWhole.format(p / 100);
  return inr.format(p / 100);
}

/** `amount * bps / 10000`, rounded half-up, integer-safe. */
export function percentOf(amount: Paise, bps: number): Paise {
  return Math.round((amount * bps) / 10_000);
}

/** Round to the nearest rupee; returns the adjusted total and the signed round-off. */
export function roundToRupee(p: Paise): { total: Paise; roundOff: Paise } {
  const total = Math.round(p / 100) * 100;
  return { total, roundOff: total - p };
}
