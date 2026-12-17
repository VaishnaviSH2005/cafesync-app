import { describe, expect, it } from "vitest";
import { availableActions, canTransition, TRANSITIONS } from "@/server/platform/transitions";

describe("approval state machine", () => {
  it("PENDING can be approved or rejected only", () => {
    expect(availableActions("PENDING").sort()).toEqual(["approve", "reject"]);
  });
  it("APPROVED can only be suspended", () => expect(availableActions("APPROVED")).toEqual(["suspend"]));
  it("SUSPENDED can only be reactivated", () => expect(availableActions("SUSPENDED")).toEqual(["reactivate"]));
  it("REJECTED has no admin action (the owner resubmits)", () => {
    expect(availableActions("REJECTED")).toEqual([]);
    expect(canTransition("resubmit", "REJECTED")).toBe(true);
  });
  it("forbids skipping states", () => {
    expect(canTransition("approve", "APPROVED")).toBe(false);
    expect(canTransition("approve", "REJECTED")).toBe(false);
    expect(canTransition("approve", "SUSPENDED")).toBe(false);
    expect(canTransition("suspend", "PENDING")).toBe(false);
    expect(canTransition("reactivate", "APPROVED")).toBe(false);
    expect(canTransition("resubmit", "PENDING")).toBe(false);
  });
  it("destructive actions require a reason", () => {
    expect(TRANSITIONS.reject.needsReason).toBe(true);
    expect(TRANSITIONS.suspend.needsReason).toBe(true);
    expect(TRANSITIONS.approve.needsReason).toBe(false);
  });
});
