/**
 * Paid extras a café can switch on, on top of its plan. Free, Basic and Pro don't include them.
 * The platform admin turns an add-on on or off for a café (it is kept in the café's feature flags).
 */
export const UPI_ADDON = {
  name: "UPI payments",
  pricePaise: 49_900,
  intervalDays: 30,
  /** What the café gets, in plain words. */
  summary: "Guests pay from the table straight to your own UPI ID or scanner, and the bill shows a UPI QR with the exact amount.",
  /** What it is not, so nobody expects more. */
  note: "Not included in the Free, Basic or Pro plan.",
} as const;

/** Has the platform switched the UPI add-on on for this café? */
export const hasUpiAddon = (featureFlags: unknown) => (featureFlags as { upiPayments?: boolean } | null)?.upiPayments === true;

/** The café's UPI ID and scanner picture, or empty ones when the add-on is off. */
export function upiDetails(billing: { upiId: string; upiQrKey: string }, featureFlags: unknown) {
  return hasUpiAddon(featureFlags) ? { upiId: billing.upiId, upiQrKey: billing.upiQrKey } : { upiId: "", upiQrKey: "" };
}
