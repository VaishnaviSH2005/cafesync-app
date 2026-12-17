import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { requireTenant } from "./context";
import { scopeArgs } from "./scope";

/**
 * Two database connections, two different roles:
 *
 *  - `db`      → role `cafeos_app`. Subject to Row-Level Security. Every query is rewritten by
 *                `scopeArgs` (Layer A) AND filtered by Postgres policies (Layer B) using the
 *                `app.cafe_id` setting that this module sets inside the same transaction.
 *  - `adminDb` → role `cafeos_admin` (BYPASSRLS). For platform code only: auth lookups,
 *                registration, the Super Admin panel, resolving a table token to its cafe.
 *                Importing it outside `src/server/platform`, `src/server/auth`, `src/app/admin`
 *                and `prisma/` is blocked by ESLint (see eslint.config.mjs).
 */

function requiredEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable ${name}`);
  return v;
}

function makeBase(url: string, max: number) {
  // Every tenant query is a small transaction. Prisma's 2s wait fails requests whenever the server is
  // briefly busy (a cold start, a traffic burst), so queue longer instead of erroring.
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max }), transactionOptions: { maxWait: 10_000, timeout: 15_000 } });
}

type Base = ReturnType<typeof makeBase>;
const globalForPrisma = globalThis as unknown as { __cafeosApp?: Base; __cafeosAdmin?: Base };

/** Un-extended app-role client. Internal: never exported, so nobody can skip the scoping. */
function appBase(): Base {
  return (globalForPrisma.__cafeosApp ??= makeBase(requiredEnv("DATABASE_URL"), 10));
}

/** Platform-level client that bypasses RLS. Treat every use as a deliberate, reviewed exception. */
export const adminDb: Base = new Proxy({} as Base, {
  get(_t, prop) {
    const client = (globalForPrisma.__cafeosAdmin ??= makeBase(requiredEnv("ADMIN_DATABASE_URL"), 5));
    const value = Reflect.get(client, prop, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

/**
 * Single-statement tenant client. Each call runs `set_config` + the (scoped) query in one
 * batch transaction so the RLS setting is guaranteed to be on the same connection.
 * For multi-statement atomic work use `tenantTx`.
 */
function createTenantClient() {
  const base = appBase();
  return base.$extends({
    name: "tenant-isolation",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const { cafeId } = requireTenant();
          const scoped = scopeArgs(model, operation, args as Record<string, unknown>, cafeId);
          const [, result] = await base.$transaction([
            base.$executeRaw`SELECT set_config('app.cafe_id', ${cafeId}, true)`,
            query(scoped as never) as never,
          ]);
          return result;
        },
      },
    },
  });
}

type TenantClient = ReturnType<typeof createTenantClient>;
const globalForTenant = globalThis as unknown as { __cafeosTenant?: TenantClient };

/**
 * Tenant-scoped Prisma client. Requires an active tenant context (`withAuth` or the customer
 * table-token resolver). Do NOT call `db.$transaction` — use `tenantTx` instead.
 */
export const db: TenantClient = new Proxy({} as TenantClient, {
  get(_t, prop) {
    const client = (globalForTenant.__cafeosTenant ??= createTenantClient());
    return Reflect.get(client, prop, client);
  },
});

/**
 * Scope-only client used inside `tenantTx`: rewrites args but does not open its own transaction,
 * because the surrounding interactive transaction already carries `app.cafe_id`.
 */
function createScopedClient() {
  return appBase().$extends({
    name: "tenant-isolation-tx",
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          const { cafeId } = requireTenant();
          return query(scopeArgs(model, operation, args as Record<string, unknown>, cafeId) as never);
        },
      },
    },
  });
}

type ScopedClient = ReturnType<typeof createScopedClient>;
const globalForScoped = globalThis as unknown as { __cafeosScoped?: ScopedClient };
export type TenantTx = Parameters<Parameters<ScopedClient["$transaction"]>[0]>[0];

/** Atomic multi-statement unit of work, scoped to the current tenant. */
export async function tenantTx<T>(fn: (tx: TenantTx) => Promise<T>, opts: { timeout?: number } = {}): Promise<T> {
  const { cafeId } = requireTenant();
  const scoped = (globalForScoped.__cafeosScoped ??= createScopedClient());
  return scoped.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.cafe_id', ${cafeId}, true)`;
      return fn(tx);
    },
    { timeout: opts.timeout ?? 15_000, maxWait: 10_000 },
  );
}

/** Test/shutdown helper. */
export async function disconnectAll() {
  await Promise.all([globalForPrisma.__cafeosApp?.$disconnect(), globalForPrisma.__cafeosAdmin?.$disconnect()]);
  globalForPrisma.__cafeosApp = undefined;
  globalForPrisma.__cafeosAdmin = undefined;
  globalForTenant.__cafeosTenant = undefined;
  globalForScoped.__cafeosScoped = undefined;
}
