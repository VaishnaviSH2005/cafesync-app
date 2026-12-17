import { describe, expect, it } from "vitest";
import { formatINR, percentOf, roundToRupee, rupeesToPaise } from "@/lib/money";

describe("money", () => {
  it("converts rupees to integer paise without float drift", () => {
    expect(rupeesToPaise(0.1 + 0.2)).toBe(30);
    expect(rupeesToPaise("149.50")).toBe(14950);
  });
  it("computes GST in basis points", () => {
    expect(percentOf(10_000, 500)).toBe(500); // 5% of ₹100
    expect(percentOf(33_333, 250)).toBe(833); // 2.5% rounded half-up
  });
  it("rounds bills to the nearest rupee and reports the adjustment", () => {
    expect(roundToRupee(12_349)).toEqual({ total: 12_300, roundOff: -49 });
    expect(roundToRupee(12_350)).toEqual({ total: 12_400, roundOff: 50 });
  });
  it("formats Indian rupees with lakh grouping", () => {
    expect(formatINR(12_345_600)).toMatch(/1,23,456\.00/);
    expect(formatINR(15_000, { compact: true })).toMatch(/150$/);
  });
});
