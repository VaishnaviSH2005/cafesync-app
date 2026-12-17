import { describe, expect, it } from "vitest";
import { ACTION_PERMISSIONS, availableOrderActions, checkGroupSelection, isActive, lineTotal, minutesSince, nextStatus, ORDER_FLOW, type OrderStatus } from "@/lib/order-rules";

describe("order lifecycle", () => {
  it("walks the happy path", () => {
    expect(nextStatus("PENDING_CONFIRMATION", "accept")).toBe("NEW");
    expect(nextStatus("NEW", "start")).toBe("PREPARING");
    expect(nextStatus("PREPARING", "ready")).toBe("READY");
    expect(nextStatus("READY", "serve")).toBe("SERVED");
  });
  it("lets the kitchen skip straight to ready (cold drinks)", () => expect(nextStatus("NEW", "ready")).toBe("READY"));
  it("refuses jumps and going backwards", () => {
    expect(nextStatus("NEW", "serve")).toBeNull();
    expect(nextStatus("PENDING_CONFIRMATION", "start")).toBeNull();
    expect(nextStatus("READY", "start")).toBeNull();
    expect(nextStatus("SERVED", "ready")).toBeNull();
  });
  it("can cancel until it is served, never after", () => {
    for (const s of ["PENDING_CONFIRMATION", "NEW", "PREPARING", "READY"] as OrderStatus[]) expect(nextStatus(s, "cancel")).toBe("CANCELLED");
    expect(nextStatus("SERVED", "cancel")).toBeNull();
    expect(nextStatus("CANCELLED", "cancel")).toBeNull();
  });
  it("final states offer no actions", () => {
    expect(availableOrderActions("SERVED")).toEqual([]);
    expect(availableOrderActions("CANCELLED")).toEqual([]);
    expect(availableOrderActions("NEW").sort()).toEqual(["cancel", "ready", "start"]);
  });
  it("every action has at least one permission and only the kitchen-safe ones allow kds.use", () => {
    for (const perms of Object.values(ACTION_PERMISSIONS)) expect(perms.length).toBeGreaterThan(0);
    expect(ACTION_PERMISSIONS.cancel).toEqual(["orders.cancel"]);
    expect(ACTION_PERMISSIONS.serve).not.toContain("kds.use");
    expect(ACTION_PERMISSIONS.accept).not.toContain("kds.use");
  });
  it("only in-progress statuses are 'active'", () => {
    expect(["PENDING_CONFIRMATION", "NEW", "PREPARING", "READY"].every(isActive)).toBe(true);
    expect(isActive("SERVED") || isActive("CANCELLED")).toBe(false);
    expect(Object.keys(ORDER_FLOW)).toHaveLength(6);
  });
});

describe("pricing", () => {
  it("(unit + add-ons) × quantity, in paise", () => {
    expect(lineTotal(6000, [1500, 2000], 2)).toEqual({ modifiersPaise: 3500, lineTotalPaise: 19000 });
    expect(lineTotal(8000, [], 1)).toEqual({ modifiersPaise: 0, lineTotalPaise: 8000 });
    expect(lineTotal(0, [0], 3).lineTotalPaise).toBe(0);
  });
  it("group min/max messages", () => {
    const g = { name: "Sugar", minSelect: 1, maxSelect: 1 };
    expect(checkGroupSelection(g, 1)).toBeNull();
    expect(checkGroupSelection(g, 0)).toMatch(/choose an option for “Sugar”/i);
    expect(checkGroupSelection(g, 2)).toMatch(/at most 1/);
    expect(checkGroupSelection({ name: "Extras", minSelect: 0, maxSelect: 2 }, 0)).toBeNull();
    expect(checkGroupSelection({ name: "Extras", minSelect: 2, maxSelect: 3 }, 1)).toMatch(/at least 2/);
  });
  it("minutesSince never goes negative", () => {
    expect(minutesSince(new Date(Date.now() - 5 * 60_000 - 100))).toBe(5);
    expect(minutesSince(new Date(Date.now() + 60_000))).toBe(0);
  });
});
