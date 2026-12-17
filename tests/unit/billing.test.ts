import { describe, expect, it } from "vitest";
import { allocate, computeBill, couponProblem, discountAmount, upiLink } from "@/lib/billing";
import { cafeSettings, happyPercent, happyPrice, inWindow } from "@/lib/cafe-settings";
import { ascii, columns, kotEscpos, receiptEscpos, wrap, type Receipt } from "@/lib/receipt";

const line = (lineTotalPaise: number, taxBps = 500) => ({ lineTotalPaise, taxBps });

describe("computeBill", () => {
  it("adds GST on top and splits it into CGST and SGST", () => {
    const b = computeBill({ lines: [line(20_000)], gstInclusive: false, serviceChargeBps: 0 });
    expect(b).toMatchObject({ subtotalPaise: 20_000, cgstPaise: 500, sgstPaise: 500, totalPaise: 21_000, roundOffPaise: 0 });
  });

  it("extracts GST from inclusive prices without changing the total", () => {
    const b = computeBill({ lines: [line(10_500)], gstInclusive: true, serviceChargeBps: 0 });
    expect(b.totalPaise).toBe(10_500);
    expect(b.taxBreakup).toEqual([{ rateBps: 500, taxable: 10_000, cgst: 250, sgst: 250 }]);
  });

  it("spreads a discount across tax rates and charges tax on what remains", () => {
    const b = computeBill({ lines: [line(10_000, 500), line(10_000, 1800)], gstInclusive: false, serviceChargeBps: 0, discount: { type: "PERCENT", value: 1000 } });
    expect(b.discountPaise).toBe(2000);
    expect(b.cgstPaise + b.sgstPaise).toBe(450 + 1620);
    expect(b.totalPaise).toBe(Math.round((18_000 + 2070) / 100) * 100);
  });

  it("taxes the service charge and never taxes the tip", () => {
    const b = computeBill({ lines: [line(100_000)], gstInclusive: false, serviceChargeBps: 1000, tipPaise: 5000 });
    expect(b.serviceChargePaise).toBe(10_000);
    expect(b.cgstPaise + b.sgstPaise).toBe(5500);
    expect(b.totalPaise).toBe(100_000 + 10_000 + 5500 + 5000);
  });

  it("rounds to the nearest rupee and records the round-off", () => {
    const b = computeBill({ lines: [line(3333)], gstInclusive: false, serviceChargeBps: 0 });
    expect(b.totalPaise % 100).toBe(0);
    expect(b.totalPaise - b.roundOffPaise).toBe(3333 + b.cgstPaise + b.sgstPaise);
  });

  it("never discounts below zero and respects a coupon cap", () => {
    expect(discountAmount(5000, { type: "FLAT", value: 9000 })).toBe(5000);
    expect(discountAmount(100_000, { type: "PERCENT", value: 5000 }, 7500)).toBe(7500);
    expect(computeBill({ lines: [line(5000)], gstInclusive: false, serviceChargeBps: 0, discount: { type: "PERCENT", value: 10_000 } }).totalPaise).toBe(0);
  });

  it("allocates every paisa", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(7, [0, 0])).toEqual([0, 0]);
  });
});

describe("coupons and UPI", () => {
  const base = { isActive: true, minOrderPaise: 10_000, validFrom: null, validUntil: null, usageLimit: 5, usedCount: 0 };
  it("explains why a coupon can't be used", () => {
    expect(couponProblem(base, 10_000)).toBeNull();
    expect(couponProblem(base, 9999)).toMatch(/minimum/);
    expect(couponProblem({ ...base, usedCount: 5 }, 20_000)).toMatch(/fully used/);
    expect(couponProblem({ ...base, isActive: false }, 20_000)).toMatch(/off/);
    expect(couponProblem({ ...base, validUntil: new Date("2020-01-01") }, 20_000)).toMatch(/expired/);
  });
  it("builds a UPI intent with the exact amount", () => {
    const url = new URL(upiLink({ vpa: "cafe@okaxis", payee: "Kaapi Katte", amountPaise: 12_350, note: "Bill 7" }));
    expect(url.protocol).toBe("upi:");
    expect(url.searchParams.get("pa")).toBe("cafe@okaxis");
    expect(url.searchParams.get("am")).toBe("123.50");
    expect(url.searchParams.get("pn")).toBe("Kaapi Katte");
  });
});

describe("happy hour and schedules (IST)", () => {
  const at = (iso: string) => new Date(iso); // 2026-12-07 is a Monday
  it("matches the window in Indian time, including overnight windows", () => {
    expect(inWindow({ from: "16:00", to: "18:00", days: [1] }, at("2026-12-07T11:00:00Z"))).toBe(true); // 16:30 IST
    expect(inWindow({ from: "16:00", to: "18:00", days: [1] }, at("2026-12-07T13:00:00Z"))).toBe(false); // 18:30 IST
    expect(inWindow({ from: "22:00", to: "02:00", days: [0] }, at("2026-12-06T19:30:00Z"))).toBe(true); // Mon 01:00 IST belongs to Sunday
  });
  it("applies only to the chosen categories and rounds to a rupee", () => {
    const h = cafeSettings({ happyHour: { enabled: true, days: [1], from: "00:00", to: "23:59", percentOff: 15, categoryIds: ["a"] } }).happyHour;
    expect(happyPercent(h, "a", at("2026-12-07T06:00:00Z"))).toBe(15);
    expect(happyPercent(h, "b", at("2026-12-07T06:00:00Z"))).toBe(0);
    expect(happyPrice(7000, 15)).toBe(6000);
    expect(happyPrice(7000, 0)).toBe(7000);
  });
  it("falls back to safe defaults for junk settings", () => {
    const s = cafeSettings({ minOrderPaise: -5, geofence: { radiusM: 1 }, billing: "x" });
    expect(s).toMatchObject({ minOrderPaise: 0, orderingEnabled: true, geofence: { enabled: false, radiusM: 50 } });
  });
});

describe("thermal printing", () => {
  const receipt: Receipt = {
    cafe: { name: "Kaapi Kattè ₹", address: "MCC B Block, Davangere", phone: "+918192000001", gstin: "29ABCDE1234F1Z5", fssai: "11222333000111", logo: null, accent: "#9B1B30" },
    billNo: 12, status: "OPEN", dateIso: "2026-12-07T10:00:00Z", table: "Table 3", customerName: null,
    items: [{ name: "Benne Dose with an extremely long descriptive name that must wrap", detail: "Extra butter", qty: 2, unitPaise: 7000, totalPaise: 14_000 }],
    gstInclusive: false, subtotalPaise: 14_000, discountPaise: 0, couponCode: null, serviceChargePaise: 0,
    taxBreakup: [{ rateBps: 500, taxable: 14_000, cgst: 350, sgst: 350 }], roundOffPaise: 0, tipPaise: 0, totalPaise: 14_700, paidPaise: 0, payments: [],
    upi: "upi://pay?pa=cafe@okaxis&am=147.00", footer: "Thank you!",
  };

  it("keeps every line within the paper width", () => {
    for (const w of [32, 48]) {
      expect(wrap("a".repeat(100), w).every((l) => l.length <= w)).toBe(true);
      expect(columns("A very long item name that cannot possibly fit on one line", "1,234.00", w).every((l) => l.length <= w)).toBe(true);
    }
    expect(ascii("₹ 10 – ದೋಸೆ")).toBe("Rs. 10 -");
  });

  it("emits ESC/POS with init, UPI QR data and a paper cut", () => {
    for (const width of [58, 80] as const) {
      const bytes = receiptEscpos(receipt, width);
      expect([...bytes.subarray(0, 2)]).toEqual([0x1b, 0x40]);
      expect([...bytes.subarray(-4)]).toEqual([0x1d, 0x56, 66, 0]);
      const text = bytes.toString("latin1");
      expect(text).toContain("GSTIN: 29ABCDE1234F1Z5");
      expect(text).toContain(receipt.upi);
      expect(text).toContain("Rs. 147.00");
    }
  });

  it("prints a kitchen ticket with notes", () => {
    const text = kotEscpos({ orderNo: 4, table: "Table 3", dateIso: receipt.dateIso, note: "Less spicy", items: [{ qty: 1, name: "Idli", detail: null, note: "no sambar" }] }, 80).toString("latin1");
    expect(text).toContain("ORDER 4");
    expect(text).toContain("** no sambar");
    expect(text).toContain("Note: Less spicy");
  });
});
