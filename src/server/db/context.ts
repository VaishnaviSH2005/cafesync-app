import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Who is acting, and for which cafe. Established once per request (by `withAuth`, or by the
 * customer table-token resolver) and read by the tenant Prisma extension on every query.
 * The cafeId NEVER comes from client-supplied input.
 */
export interface TenantContext {
  cafeId: string;
  actorType: "user" | "customer" | "system";
  actorId?: string;
}

// Shared through globalThis: the tenant Prisma client is cached globally, and Next can bundle this module
// more than once (server layers, dev recompiles). A module-local store would make a cached client look
// at a different store than the one `runWithTenant` writes to, and queries would lose their tenant.
const globalForStorage = globalThis as unknown as { __cafeosTenantStorage?: AsyncLocalStorage<TenantContext> };
const storage = (globalForStorage.__cafeosTenantStorage ??= new AsyncLocalStorage<TenantContext>());

/**
 * Run `fn` with a tenant context. Everything awaited inside inherits it.
 *
 * `fn` is awaited INSIDE the scope on purpose: Prisma queries are lazy thenables that only start
 * when awaited, so returning one un-awaited would execute it after the context has been left.
 */
export function runWithTenant<T>(ctx: TenantContext, fn: () => PromiseLike<T>): Promise<T> {
  return storage.run(ctx, async () => await fn());
}

export function getTenant(): TenantContext | undefined {
  return storage.getStore();
}

export class TenantContextError extends Error {
  constructor() {
    super("No tenant context: tenant-scoped queries must run inside runWithTenant()/withAuth().");
    this.name = "TenantContextError";
  }
}

export function requireTenant(): TenantContext {
  const ctx = storage.getStore();
  if (!ctx) throw new TenantContextError();
  return ctx;
}
