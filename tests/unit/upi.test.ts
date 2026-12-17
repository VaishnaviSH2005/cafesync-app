import { describe, expect, it } from "vitest";
import { upiIdFromQr } from "@/lib/upi";

describe("upiIdFromQr", () => {
  it.each([
    ["upi://pay?pa=cafe@okaxis&pn=Kaapi%20Katte", "cafe@okaxis"],
    ["UPI://PAY?pn=X&pa=9876543210@ybl&mc=5812&mode=02", "9876543210@ybl"],
    ["  upi://pay?pa=shop.name-1%40paytm  ", "shop.name-1@paytm"],
  ])("reads the ID from %s", (text, id) => {
    expect(upiIdFromQr(text)).toBe(id);
  });

  it.each([
    "https://example.com/?pa=cafe@okaxis",
    "000201010211261234",
    "upi://pay?pn=NoId",
    "upi://pay?pa=not-an-id",
    "upi://pay?pa=<script>@x",
    "",
  ])("finds nothing in %j", (text) => {
    expect(upiIdFromQr(text)).toBeNull();
  });
});
