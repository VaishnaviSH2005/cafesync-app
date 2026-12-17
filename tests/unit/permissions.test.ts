import { describe, expect, it } from "vitest";
import { can, effectivePermissions, STAFF_PRESETS } from "@/server/auth/permissions";

describe("role matrix", () => {
  it("super admin holds only platform permissions", () => {
    expect(can({ role: "SUPER_ADMIN" }, "platform.cafes.manage")).toBe(true);
    expect(can({ role: "SUPER_ADMIN" }, "orders.manage")).toBe(false);
  });

  it("owner has every cafe permission and no platform ones", () => {
    expect(can({ role: "OWNER" }, "cafe.billing.manage")).toBe(true);
    expect(can({ role: "OWNER" }, "staff.manage")).toBe(true);
    expect(can({ role: "OWNER" }, "platform.cafes.manage")).toBe(false);
  });

  it("manager cannot touch subscription/payment keys or cafe settings", () => {
    expect(can({ role: "MANAGER" }, "menu.manage")).toBe(true);
    expect(can({ role: "MANAGER" }, "staff.manage")).toBe(true);
    expect(can({ role: "MANAGER" }, "cafe.billing.manage")).toBe(false);
    expect(can({ role: "MANAGER" }, "cafe.settings.manage")).toBe(false);
  });

  it("staff get exactly their stored permissions", () => {
    const cashier = { role: "STAFF" as const, permissions: STAFF_PRESETS.CASHIER.permissions };
    expect(can(cashier, "billing.collect")).toBe(true);
    expect(can(cashier, "menu.manage")).toBe(false);
    expect(can(cashier, "kds.use")).toBe(false);
    const kitchen = { role: "STAFF" as const, permissions: STAFF_PRESETS.KITCHEN.permissions };
    expect(can(kitchen, "kds.use")).toBe(true);
    expect(can(kitchen, "billing.collect")).toBe(false);
  });

  it("ignores unknown keys and refuses to let staff hold platform permissions", () => {
    const set = effectivePermissions({ role: "STAFF", permissions: ["orders.view", "nonsense", "platform.cafes.manage"] });
    expect([...set]).toEqual(["orders.view"]);
  });
});
