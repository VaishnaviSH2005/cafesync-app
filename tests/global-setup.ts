import { execSync } from "node:child_process";
import { config } from "dotenv";

/** Apply all migrations to the test database once before the suite runs. */
export default function setup() {
  config({ path: ".env.test", override: true, quiet: true });
  if (!process.env.ADMIN_DATABASE_URL?.includes("cafeos_test")) {
    throw new Error("Refusing to run tests: .env.test must point ADMIN_DATABASE_URL at the cafeos_test database. Run `npm run db:setup` first.");
  }
  execSync("npx prisma migrate deploy", { stdio: "inherit", env: process.env });
}
