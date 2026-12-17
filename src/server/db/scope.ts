/**
 * Pure argument-rewriting for tenant isolation (Layer A). Kept free of Prisma imports so it is
 * trivially unit-testable. Layer B (PostgreSQL RLS) backs this up if anything slips through.
 */

/** Models whose rows belong to exactly one cafe, and the column that says which. */
export const TENANT_SCOPE_FIELD: Record<string, string> = {
  Cafe: "id",
  CafeDocument: "cafeId",
  User: "cafeId",
  Subscription: "cafeId",
  Invoice: "cafeId",
  Zone: "cafeId",
  CafePhoto: "cafeId",
  Reservation: "cafeId",
  Table: "cafeId",
  TableSession: "cafeId",
  ServiceRequest: "cafeId",
  MenuCategory: "cafeId",
  MenuItem: "cafeId",
  ItemVariant: "cafeId",
  ModifierGroup: "cafeId",
  Modifier: "cafeId",
  MenuItemModifierGroup: "cafeId",
  PriceHistory: "cafeId",
  Order: "cafeId",
  OrderItem: "cafeId",
  OrderItemModifier: "cafeId",
  Bill: "cafeId",
  Payment: "cafeId",
  Coupon: "cafeId",
  Customer: "cafeId",
  Feedback: "cafeId",
  StaffShift: "cafeId",
  PrinterConfig: "cafeId",
  PrintJob: "cafeId",
  SupportTicket: "cafeId",
  TicketMessage: "cafeId",
  Notification: "cafeId",
  AuditLog: "cafeId",
  Counter: "cafeId",
};

/** Platform-wide tables a cafe may read (never write) through the tenant client. */
export const GLOBAL_READONLY_MODELS = new Set(["Plan", "Announcement"]);

const READ_OPS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
]);

type Args = Record<string, unknown> | undefined;
type Obj = Record<string, unknown>;

function withoutKeys(obj: unknown, keys: string[]): Obj {
  const copy: Obj = { ...((obj as Obj) ?? {}) };
  for (const k of keys) delete copy[k];
  return copy;
}

/** Keys a caller must never be able to set/modify on update. */
function protectedKeys(model: string, field: string): string[] {
  return model === "Cafe" ? ["id"] : [field, "cafe"];
}

export class TenantViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TenantViolationError";
  }
}

/**
 * Return `args` rewritten so the operation can only touch `cafeId`'s rows.
 * Deny-by-default: unknown models/operations throw instead of passing through.
 */
export function scopeArgs(model: string, operation: string, args: Args, cafeId: string): Args {
  if (GLOBAL_READONLY_MODELS.has(model)) {
    if (!READ_OPS.has(operation)) {
      throw new TenantViolationError(`${model} is read-only for tenants (attempted ${operation}).`);
    }
    return args;
  }

  const field = TENANT_SCOPE_FIELD[model];
  if (!field) {
    throw new TenantViolationError(`${model} is not accessible through the tenant client.`);
  }

  const a: Obj = { ...(args ?? {}) };
  const guard = { [field]: cafeId };
  const forbidden = protectedKeys(model, field);
  const isCafe = model === "Cafe";

  switch (operation) {
    case "findUnique":
    case "findUniqueOrThrow":
    case "findFirst":
    case "findFirstOrThrow":
    case "findMany":
    case "count":
    case "aggregate":
    case "groupBy":
    case "delete":
    case "deleteMany":
      a.where = { ...((a.where as Obj) ?? {}), ...guard };
      return a;

    case "update":
    case "updateMany":
    case "updateManyAndReturn":
      a.where = { ...((a.where as Obj) ?? {}), ...guard };
      a.data = withoutKeys(a.data, forbidden);
      return a;

    case "create":
      if (isCafe) throw new TenantViolationError("Cafes cannot be created through the tenant client.");
      a.data = { ...withoutKeys(a.data, forbidden), ...guard };
      return a;

    case "createMany":
    case "createManyAndReturn": {
      if (isCafe) throw new TenantViolationError("Cafes cannot be created through the tenant client.");
      const rows = Array.isArray(a.data) ? a.data : [a.data];
      a.data = rows.map((row) => ({ ...withoutKeys(row, forbidden), ...guard }));
      return a;
    }

    case "upsert":
      if (isCafe) throw new TenantViolationError("Cafes cannot be upserted through the tenant client.");
      a.where = { ...((a.where as Obj) ?? {}), ...guard };
      a.create = { ...withoutKeys(a.create, forbidden), ...guard };
      a.update = withoutKeys(a.update, forbidden);
      return a;

    default:
      throw new TenantViolationError(`Operation "${operation}" is not permitted on the tenant client.`);
  }
}
