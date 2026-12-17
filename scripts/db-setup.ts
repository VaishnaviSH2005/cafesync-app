/**
 * One-time local database bootstrap. Run with a Postgres SUPERUSER:
 *
 *   PGSUPER_PASSWORD='your-postgres-password' npm run db:setup
 *
 * Optional: PGSUPER_USER (default "postgres"), PGHOST (localhost), PGPORT (5432).
 *
 * It creates:
 *   - role cafeos_admin  (LOGIN, BYPASSRLS, CREATEDB)  → owns the schema; used by migrations/seed/platform code
 *   - role cafeos_app    (LOGIN, NOBYPASSRLS)          → the restricted role the app runs tenant queries as
 *   - databases cafeos and cafeos_test (owned by cafeos_admin)
 * …and writes the connection strings to .env and .env.test with freshly generated passwords.
 * Safe to re-run: existing roles/databases are reused and passwords are rotated.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Client } from "pg";

const host = process.env.PGHOST ?? "localhost";
const port = Number(process.env.PGPORT ?? 5432);
const superUser = process.env.PGSUPER_USER ?? "postgres";
const superPassword = process.env.PGSUPER_PASSWORD;

if (!superPassword) {
  console.error("Set PGSUPER_PASSWORD to your Postgres superuser password.");
  process.exit(1);
}

const secret = () => randomBytes(18).toString("base64url");
const adminPw = secret();
const appPw = secret();

/** Postgres identifiers/literals cannot be parameterised in DDL; ours are fixed or base64url-safe. */
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

async function main() {
  const admin = new Client({ host, port, user: superUser, password: superPassword, database: "postgres" });
  await admin.connect();

  for (const [role, opts, pw] of [
    ["cafeos_admin", "LOGIN BYPASSRLS CREATEDB NOSUPERUSER", adminPw],
    ["cafeos_app", "LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB", appPw],
  ] as const) {
    const exists = (await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role])).rowCount;
    await admin.query(`${exists ? "ALTER" : "CREATE"} ROLE ${role} WITH ${opts} PASSWORD ${lit(pw)}`);
  }

  for (const dbName of ["cafeos", "cafeos_test"]) {
    const exists = (await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName])).rowCount;
    if (!exists) await admin.query(`CREATE DATABASE ${dbName} OWNER cafeos_admin`);
    // The app role may connect, but owns nothing; privileges are granted by the RLS migration.
    await admin.query(`GRANT CONNECT ON DATABASE ${dbName} TO cafeos_app`);
  }
  await admin.end();

  const url = (user: string, pw: string, db: string) => `postgresql://${user}:${pw}@${host}:${port}/${db}`;

  upsertEnv(".env", {
    ADMIN_DATABASE_URL: url("cafeos_admin", adminPw, "cafeos"),
    DATABASE_URL: url("cafeos_app", appPw, "cafeos"),
    AUTH_SECRET: existingEnv(".env").AUTH_SECRET && existingEnv(".env").AUTH_SECRET !== "CHANGE_ME" ? existingEnv(".env").AUTH_SECRET : randomBytes(32).toString("base64"),
  });
  upsertEnv(".env.test", {
    ADMIN_DATABASE_URL: url("cafeos_admin", adminPw, "cafeos_test"),
    DATABASE_URL: url("cafeos_app", appPw, "cafeos_test"),
    AUTH_SECRET: "test-secret-not-for-production-use-0123456789",
  });

  console.log("✔ Roles cafeos_admin / cafeos_app and databases cafeos / cafeos_test are ready.");
  console.log("✔ Wrote .env and .env.test (git-ignored). Next: npm run db:migrate");
}

function existingEnv(file: string): Record<string, string> {
  if (!existsSync(file)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^"|"$/g, "");
  }
  return out;
}

function upsertEnv(file: string, values: Record<string, string>) {
  let text = existsSync(file) ? readFileSync(file, "utf8") : "";
  for (const [k, v] of Object.entries(values)) {
    const line = `${k}="${v}"`;
    const re = new RegExp(`^${k}=.*$`, "m");
    text = re.test(text) ? text.replace(re, line) : `${text.replace(/\n?$/, "\n")}${line}\n`;
  }
  writeFileSync(file, text);
}

main().catch((e) => {
  console.error("Setup failed:", e.message);
  process.exit(1);
});
