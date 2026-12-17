import { describe, expect, it } from "vitest";
import { scopeArgs, TenantViolationError } from "@/server/db/scope";

const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

describe("scopeArgs (tenant isolation, layer A)", () => {
  it("forces cafeId on reads, overriding any client-supplied value", () => {
    const out = scopeArgs("Order", "findMany", { where: { cafeId: B, status: "NEW" } }, A);
    expect(out).toEqual({ where: { cafeId: A, status: "NEW" } });
  });

  it("scopes findUnique by adding the tenant filter next to the unique key", () => {
    expect(scopeArgs("MenuItem", "findUnique", { where: { id: "x" } }, A)).toEqual({ where: { id: "x", cafeId: A } });
  });

  it("scopes with no args at all", () => {
    expect(scopeArgs("Table", "findMany", undefined, A)).toEqual({ where: { cafeId: A } });
    expect(scopeArgs("Table", "count", {}, A)).toEqual({ where: { cafeId: A } });
  });

  it("scopes deletes and updates and strips attempts to move rows between cafes", () => {
    expect(scopeArgs("Table", "delete", { where: { id: "t" } }, A)).toEqual({ where: { id: "t", cafeId: A } });
    const upd = scopeArgs("Table", "update", { where: { id: "t" }, data: { cafeId: B, capacity: 6 } }, A) as {
      where: object;
      data: object;
    };
    expect(upd.where).toEqual({ id: "t", cafeId: A });
    expect(upd.data).toEqual({ capacity: 6 });
  });

  it("stamps cafeId on create and drops a conflicting relation connect", () => {
    const out = scopeArgs("Zone", "create", { data: { name: "Garden", cafeId: B, cafe: { connect: { id: B } } } }, A) as {
      data: Record<string, unknown>;
    };
    expect(out.data).toEqual({ name: "Garden", cafeId: A });
  });

  it("stamps every row of createMany", () => {
    const out = scopeArgs("Zone", "createMany", { data: [{ name: "a" }, { name: "b", cafeId: B }] }, A) as {
      data: Array<Record<string, unknown>>;
    };
    expect(out.data.map((r) => r.cafeId)).toEqual([A, A]);
  });

  it("scopes all three parts of an upsert", () => {
    const out = scopeArgs(
      "Customer",
      "upsert",
      { where: { cafeId_phone: { cafeId: B, phone: "1" } }, create: { phone: "1" }, update: { cafeId: B, name: "n" } },
      A,
    ) as { where: Record<string, unknown>; create: Record<string, unknown>; update: Record<string, unknown> };
    expect(where(out).cafeId).toBe(A);
    expect(out.create.cafeId).toBe(A);
    expect(out.update).toEqual({ name: "n" });
  });

  it("scopes the Cafe model by id and never allows creating or re-keying cafes", () => {
    expect(scopeArgs("Cafe", "findFirst", { where: { slug: "x" } }, A)).toEqual({ where: { slug: "x", id: A } });
    expect(() => scopeArgs("Cafe", "create", { data: {} }, A)).toThrow(TenantViolationError);
    const upd = scopeArgs("Cafe", "update", { where: {}, data: { id: B, name: "n" } }, A) as { data: object };
    expect(upd.data).toEqual({ name: "n" });
  });

  it("denies platform-only models and unknown operations (deny by default)", () => {
    expect(() => scopeArgs("OtpCode", "findMany", {}, A)).toThrow(TenantViolationError);
    expect(() => scopeArgs("RegistrationDraft", "create", { data: {} }, A)).toThrow(TenantViolationError);
    expect(() => scopeArgs("Order", "somethingNew", {}, A)).toThrow(TenantViolationError);
  });

  it("lets tenants read but not write global reference data", () => {
    expect(scopeArgs("Plan", "findMany", { where: { isActive: true } }, A)).toEqual({ where: { isActive: true } });
    expect(() => scopeArgs("Plan", "update", { where: { id: "p" }, data: {} }, A)).toThrow(TenantViolationError);
    expect(() => scopeArgs("Announcement", "delete", { where: { id: "p" } }, A)).toThrow(TenantViolationError);
  });
});

function where(o: { where: Record<string, unknown> }) {
  return o.where;
}
