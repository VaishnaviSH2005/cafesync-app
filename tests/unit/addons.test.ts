import { describe, expect, it } from "vitest";
import { hasUpiAddon, UPI_ADDON, upiDetails } from "@/lib/addons";

describe("UPI add-on", () => {
  const billing = { upiId: "cafe@okaxis", upiQrKey: "public/" + "a".repeat(32) + ".png" };

  it("costs ₹499 for 30 days", () => {
    expect(UPI_ADDON.pricePaise).toBe(49_900);
    expect(UPI_ADDON.intervalDays).toBe(30);
  });

  it("is on only when the platform switched it on", () => {
    expect(hasUpiAddon({ upiPayments: true })).toBe(true);
    for (const flags of [{}, { upiPayments: false }, { upiPayments: "yes" }, null, undefined]) expect(hasUpiAddon(flags)).toBe(false);
  });

  it("hides the payee details until then, and shows them as saved after", () => {
    expect(upiDetails(billing, {})).toEqual({ upiId: "", upiQrKey: "" });
    expect(upiDetails(billing, { upiPayments: true })).toEqual(billing);
  });
});
