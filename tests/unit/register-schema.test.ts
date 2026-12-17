import { describe, expect, it } from "vitest";
import { cafeStepSchema, defaultHours, legalStepSchema, opsStepSchema, ownerStepSchema, submitSchema } from "@/schemas/register";

const validCafe = {
  name: "Kaapi Katte", cuisines: ["South Indian"], logoKey: "public/" + "a".repeat(32) + ".png",
  pincode: "577004", locality: "MCC B Block", addressLine: "12, Kuvempu Road", phones: ["98765 43210"], openingHours: defaultHours,
};

describe("owner step", () => {
  it("normalises the phone and lowercases the email", () => {
    const r = ownerStepSchema.parse({ ownerName: "Ravi Kumar", ownerPhone: "98765 43210", ownerEmail: "  Ravi@Cafe.IN " });
    expect(r.ownerPhone).toBe("+919876543210");
    expect(r.ownerEmail).toBe("ravi@cafe.in");
  });
  it.each(["12345", "5876543210", ""])("rejects phone %s", (p) => {
    expect(ownerStepSchema.safeParse({ ownerName: "Ravi", ownerPhone: p, ownerEmail: "a@b.co" }).success).toBe(false);
  });
});

describe("café step", () => {
  it("accepts a valid café", () => expect(cafeStepSchema.safeParse(validCafe).success).toBe(true));
  it("only accepts Davangere-area PIN codes (577xxx)", () => {
    expect(cafeStepSchema.safeParse({ ...validCafe, pincode: "560001" }).success).toBe(false);
    expect(cafeStepSchema.safeParse({ ...validCafe, pincode: "577601" }).success).toBe(true);
    expect(cafeStepSchema.safeParse({ ...validCafe, pincode: "57700" }).success).toBe(false);
  });
  it("requires a logo, a cuisine and a contact number", () => {
    expect(cafeStepSchema.safeParse({ ...validCafe, logoKey: "" }).success).toBe(false);
    expect(cafeStepSchema.safeParse({ ...validCafe, cuisines: [] }).success).toBe(false);
    expect(cafeStepSchema.safeParse({ ...validCafe, phones: [] }).success).toBe(false);
  });
  it("validates opening-hours format", () => {
    const bad = { ...defaultHours, mon: { closed: false, open: "25:00", close: "22:00" } };
    expect(cafeStepSchema.safeParse({ ...validCafe, openingHours: bad }).success).toBe(false);
  });
  it("rejects non-http website links", () => {
    expect(cafeStepSchema.safeParse({ ...validCafe, website: "javascript:alert(1)" }).success).toBe(false);
    expect(cafeStepSchema.safeParse({ ...validCafe, website: "https://kaapikatte.in" }).success).toBe(true);
  });
});

describe("legal step (Indian identifiers)", () => {
  const base = { fssai: "11222333000111", pan: "ABCDE1234F", tradeLicenceKey: "private/x", idProofKey: "private/y" };
  it("accepts valid FSSAI / PAN, with GSTIN optional", () => expect(legalStepSchema.safeParse(base).success).toBe(true));
  it("FSSAI must be exactly 14 digits", () => {
    expect(legalStepSchema.safeParse({ ...base, fssai: "1122233300011" }).success).toBe(false);
    expect(legalStepSchema.safeParse({ ...base, fssai: "1122233300011A" }).success).toBe(false);
  });
  it("PAN is upper-cased and format-checked", () => {
    expect(legalStepSchema.parse({ ...base, pan: "abcde1234f" }).pan).toBe("ABCDE1234F");
    expect(legalStepSchema.safeParse({ ...base, pan: "ABCD12345F" }).success).toBe(false);
  });
  it("GSTIN: valid passes, malformed fails, empty is allowed", () => {
    expect(legalStepSchema.safeParse({ ...base, gstin: "29ABCDE1234F1Z5" }).success).toBe(true);
    expect(legalStepSchema.safeParse({ ...base, gstin: "29abcde1234f1z5" }).success).toBe(true); // upper-cased
    expect(legalStepSchema.safeParse({ ...base, gstin: "29ABCDE1234F1X5" }).success).toBe(false); // 14th char must be Z
    expect(legalStepSchema.safeParse({ ...base, gstin: "NOTAGSTIN" }).success).toBe(false);
    expect(legalStepSchema.safeParse({ ...base, gstin: "" }).success).toBe(true);
  });
  it("requires both documents", () => {
    expect(legalStepSchema.safeParse({ ...base, tradeLicenceKey: "" }).success).toBe(false);
    expect(legalStepSchema.safeParse({ ...base, idProofKey: "" }).success).toBe(false);
  });
});

describe("operations step", () => {
  const base = { tableCount: 8, services: ["DINE_IN"], gstInclusive: true, serviceChargePct: 5, printerType: "THERMAL_80" };
  it("accepts valid values", () => expect(opsStepSchema.safeParse(base).success).toBe(true));
  it("bounds tables, service charge and services", () => {
    expect(opsStepSchema.safeParse({ ...base, tableCount: 0 }).success).toBe(false);
    expect(opsStepSchema.safeParse({ ...base, tableCount: 101 }).success).toBe(false);
    expect(opsStepSchema.safeParse({ ...base, serviceChargePct: 21 }).success).toBe(false);
    expect(opsStepSchema.safeParse({ ...base, serviceChargePct: 2.3 }).success).toBe(false);
    expect(opsStepSchema.safeParse({ ...base, services: [] }).success).toBe(false);
  });
});

describe("final submission", () => {
  it("needs a strong-enough password and accepted terms", () => {
    const owner = { ownerName: "Ravi", ownerPhone: "9876543210", ownerEmail: "r@c.in" };
    const rest = { ...validCafe, fssai: "11222333000111", pan: "ABCDE1234F", tradeLicenceKey: "k", idProofKey: "k",
      tableCount: 5, services: ["DINE_IN"], gstInclusive: true, serviceChargePct: 0, printerType: "A4" };
    const ok = { ...owner, ...rest, password: "Secret123", acceptTerms: true };
    expect(submitSchema.safeParse(ok).success).toBe(true);
    expect(submitSchema.safeParse({ ...ok, password: "short1" }).success).toBe(false);
    expect(submitSchema.safeParse({ ...ok, password: "allletters" }).success).toBe(false);
    expect(submitSchema.safeParse({ ...ok, password: "12345678" }).success).toBe(false);
    expect(submitSchema.safeParse({ ...ok, acceptTerms: false }).success).toBe(false);
  });
});
