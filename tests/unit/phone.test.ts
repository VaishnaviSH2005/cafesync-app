import { describe, expect, it } from "vitest";
import { normalizeIndianPhone } from "@/lib/phone";

describe("normalizeIndianPhone", () => {
  it.each([
    ["9876543210", "+919876543210"],
    ["+91 98765 43210", "+919876543210"],
    ["091-98765-43210".replace("091", "0"), "+919876543210"],
  ])("accepts %s", (input, out) => expect(normalizeIndianPhone(input)).toBe(out));
  it.each(["12345", "5876543210", "abcdefghij", ""])("rejects %s", (input) => expect(normalizeIndianPhone(input)).toBeNull());
});
