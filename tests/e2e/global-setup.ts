import { execSync } from "node:child_process";

export const E2E_ADMIN = { email: "e2e-admin@test.local", password: "E2eAdmin#12345" };

/** Plans and a super admin on the test database. */
export default function setup() {
  execSync("npx prisma migrate deploy", { stdio: "ignore", env: process.env });
  execSync("npx prisma db seed", { stdio: "ignore", env: { ...process.env, SEED_DEMO: "false", SEED_ADMIN_EMAIL: E2E_ADMIN.email, SEED_ADMIN_PASSWORD: E2E_ADMIN.password } });
}
