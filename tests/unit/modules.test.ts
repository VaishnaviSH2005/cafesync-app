import { describe, expect, it } from "vitest";
import { CAFE_MODULES, moduleOn, moduleStates, withoutBlocked } from "@/lib/modules";

describe("café modules", () => {
  it("are on unless switched off, except paid extras which are off until switched on", () => {
    expect(moduleOn({}, "reports")).toBe(true);
    expect(moduleOn(null, "ordering")).toBe(true);
    expect(moduleOn({ reports: false }, "reports")).toBe(false);
    expect(moduleOn({}, "upiPayments")).toBe(false);
    expect(moduleOn({ upiPayments: true }, "upiPayments")).toBe(true);
    expect(moduleOn({ upiPayments: "yes" }, "upiPayments")).toBe(false);
  });

  it("lists every module's state for the admin screen", () => {
    const states = moduleStates({ customers: false, upiPayments: true });
    expect(Object.keys(states)).toEqual(CAFE_MODULES.map((m) => m.key));
    expect(states).toMatchObject({ customers: false, upiPayments: true, reports: true, guestPhone: true });
  });

  it("takes permissions away only while their module is off", () => {
    const all = new Set(["reports.view", "reports.own_shift", "customers.view", "orders.view"]);
    expect([...withoutBlocked(all, {})].sort()).toEqual([...all].sort());
    expect([...withoutBlocked(all, { reports: false })].sort()).toEqual(["customers.view", "orders.view"]);
    expect([...withoutBlocked(all, { reports: false, customers: false })]).toEqual(["orders.view"]);
  });
});
