import path from "node:path";
import { defineConfig } from "vitest/config";

// Fast, database-free unit tests.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: { environment: "node", include: ["tests/unit/**/*.test.ts"] },
});
