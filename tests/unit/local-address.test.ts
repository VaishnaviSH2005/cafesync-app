import { afterEach, describe, expect, it, vi } from "vitest";
import { isLocalAddress } from "@/lib/local-address";

describe("isLocalAddress", () => {
  it.each(["http://localhost:3000", "http://127.0.0.1:3000", "http://10.12.62.99:3000", "http://192.168.1.5", "http://172.16.0.2", "http://172.31.255.1"])("accepts %s", (url) => {
    expect(isLocalAddress(url)).toBe(true);
  });
  it.each([undefined, "", "not a url", "https://cafeos.in", "http://10.example.com", "http://172.32.0.1", "http://8.8.8.8", "https://localhost.cafeos.in"])("rejects %s", (url) => {
    expect(isLocalAddress(url)).toBe(false);
  });
});

describe("showing the verification code", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["development", "", "https://cafeos.in", true],
    ["development", "false", "http://localhost:3000", false],
    ["production", "", "http://localhost:3000", false],
    ["production", "true", "http://localhost:3000", false],
    ["production", "local", "http://localhost:3000", true],
    ["production", "local", "https://cafeos.in", false],
  ])("%s with OTP_DEV_ECHO=%j at %s → %s", async (mode, flag, url, shown) => {
    vi.stubEnv("NODE_ENV", mode);
    vi.stubEnv("OTP_DEV_ECHO", flag);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", url);
    const { echoOtp } = await import("@/server/platform/otp");
    expect(echoOtp()).toBe(shown);
  });
});
