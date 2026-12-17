import { describe, expect, it } from "vitest";
import { distanceKm, gstinCheckChar, summarize, verificationChecks, type VerificationInput } from "@/server/platform/verification";

const base: VerificationInput = {
  fssai: "11222333000111", gstin: null, pan: "ABCDE1234F", pincode: "577004", latitude: 14.4644, longitude: 75.9218,
  phones: ["+919876543210"], documentTypes: ["TRADE_LICENCE", "ID_PROOF"], ownerPhoneVerified: true, duplicates: [],
};
const level = (i: VerificationInput, id: string) => verificationChecks(i).find((c) => c.id === id)?.level;

describe("GSTIN check character", () => {
  it("matches a published valid GSTIN", () => expect(gstinCheckChar("27AAPFU0939F1Z")).toBe("V"));
  it("rejects non-GST characters", () => expect(gstinCheckChar("27aapfu0939f1z")).toBeNull());
});

describe("distance", () => {
  it("Davangere ↔ Bengaluru is roughly 250 km", () => expect(Math.round(distanceKm(14.4644, 75.9218, 12.9716, 77.5946) / 10) * 10).toBeGreaterThanOrEqual(240));
  it("zero for the same point", () => expect(distanceKm(1, 1, 1, 1)).toBe(0));
});

describe("verification checks", () => {
  it("a clean registration has no failures or warnings (GSTIN optional is a warning)", () => {
    const s = summarize(verificationChecks(base));
    expect(s.fail).toBe(0);
  });
  it("flags unverified phone and missing documents", () => {
    expect(level({ ...base, ownerPhoneVerified: false }, "phone")).toBe("fail");
    expect(level({ ...base, documentTypes: ["ID_PROOF"] }, "docs")).toBe("fail");
  });
  it("GSTIN must embed the PAN, and be Karnataka", () => {
    const g = "29ABCDE1234F1Z5";
    expect(level({ ...base, gstin: g }, "gstin-pan")).toBe("pass");
    expect(level({ ...base, gstin: g, pan: "ZZZZZ9999Z" }, "gstin-pan")).toBe("fail");
    expect(level({ ...base, gstin: "27ABCDE1234F1Z5" }, "gstin-state")).toBe("warn");
    expect(level({ ...base, gstin: "BAD" }, "gstin")).toBe("fail");
  });
  it("a far-away pin is a warning, no pin is a warning", () => {
    expect(level({ ...base, latitude: 12.97, longitude: 77.59 }, "location")).toBe("warn");
    expect(level({ ...base, latitude: null, longitude: null }, "location")).toBe("warn");
  });
  it("duplicates fail loudly and name the other café", () => {
    const checks = verificationChecks({ ...base, duplicates: [{ id: "x", name: "Other Café", field: "FSSAI" }] });
    const d = checks.find((c) => c.id.startsWith("dup-"))!;
    expect(d.level).toBe("fail");
    expect(d.detail).toContain("Other Café");
  });
});
