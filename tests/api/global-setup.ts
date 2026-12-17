import { execSync, spawn, type ChildProcess } from "node:child_process";
import { openSync } from "node:fs";
import { config } from "dotenv";

const PORT = Number(process.env.API_TEST_PORT ?? 3100);
let server: ChildProcess | undefined;

async function waitFor(url: string, ms: number) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if ((await fetch(url)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error(`Server did not become healthy at ${url} within ${ms / 1000}s`);
}

export default async function setup() {
  config({ path: ".env.test", override: true, quiet: true });
  if (!process.env.ADMIN_DATABASE_URL?.includes("cafeos_test")) throw new Error("API tests must run against cafeos_test (run `npm run db:setup`).");

  execSync("npx prisma migrate deploy", { stdio: "ignore", env: process.env });

  // Baseline platform data: the trial plan that approval assigns, and a super admin.
  const { adminDb, disconnectAll } = await import("@/server/db/client");
  const { hashPassword } = await import("@/server/auth/password");
  await adminDb.plan.upsert({
    where: { code: "TRIAL" }, update: {},
    create: { code: "TRIAL", name: "Free trial", trialDays: 14, intervalDays: 14, maxTables: 10, maxStaff: 3, maxMenuItems: 60 },
  });
  await adminDb.user.upsert({
    where: { email: "api-admin@test.local" }, update: { isActive: true, tokenVersion: 0, passwordHash: await hashPassword("ApiAdmin#123") },
    create: { email: "api-admin@test.local", name: "API Admin", passwordHash: await hashPassword("ApiAdmin#123"), role: "SUPER_ADMIN", permissions: [] },
  });
  await disconnectAll();

  process.env.API_BASE = `http://localhost:${PORT}`;
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(PORT)], {
    env: { ...process.env, NEXT_DIST_DIR: ".next-test", NEXT_PUBLIC_APP_URL: `http://localhost:${PORT}`, NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1", CRON_SECRET: "test-cron-secret" },
    // Server output goes to a log so 500s in the suite can be diagnosed.
    stdio: ["ignore", openSync(".next-test-server.log", "w"), openSync(".next-test-server.log", "a")],
  });
  await waitFor(`http://localhost:${PORT}/api/health`, 120_000);
  // Warm the routes the suite hits so first-compile latency doesn't cause flaky timeouts.
  for (const p of ["/login", "/register", "/api/v1/me", "/api/auth/csrf", "/api/admin/stats"]) await fetch(`http://localhost:${PORT}${p}`, { redirect: "manual" }).catch(() => undefined);
}

export async function teardown() {
  if (server?.pid) {
    try { execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: "ignore" }); } catch { server.kill(); }
  }
}
