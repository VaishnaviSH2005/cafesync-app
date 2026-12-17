import "dotenv/config";
import { defineConfig } from "prisma/config";

// Migrations and the seed run as the table OWNER (ADMIN_DATABASE_URL). The running app connects
// as a restricted role (DATABASE_URL) that is subject to Row-Level Security.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: process.env.ADMIN_DATABASE_URL ?? process.env.DATABASE_URL ?? "",
  },
});
