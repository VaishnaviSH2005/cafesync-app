import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminDb } from "@/server/db/client";
import { Client, PDF, fileForm } from "./client";
import { adminClient, cleanup, createApprovedCafe, PASSWORD, registerCafe } from "./fixtures";

const created: string[] = [];
let admin: Client;
beforeAll(async () => { admin = await adminClient(); });
afterAll(async () => { await cleanup(created); });

async function rejectedCafe() {
  const reg = await registerCafe(); created.push(reg.cafeId);
  await admin.post(`/api/admin/cafes/${reg.cafeId}/reject`, { reason: "Trade licence has expired — upload the renewed one." });
  const owner = new Client(); await owner.login(reg.email, PASSWORD);
  return { reg, owner };
}

describe("fix & resubmit", () => {
  it("a rejected owner corrects details and returns to the review queue", async () => {
    const { reg, owner } = await rejectedCafe();
    expect((await owner.me()).body.cafeStatus).toBe("REJECTED");

    const doc = await (await owner.req("/api/public/register/upload", { method: "POST", body: fileForm("document", PDF, "renewed.pdf", "application/pdf") })).json();
    const r = await owner.post("/api/v1/cafe/resubmit", {
      name: "Renamed Café", tagline: "Now with a valid licence", pincode: "577002", locality: "PJ Extension", landmark: "Opp. Bapuji college",
      addressLine: "99, New Road", phones: ["9876501234"], fssai: "22333444000222", gstin: "", pan: "ZZZZZ9999Z", tradeLicenceKey: doc.key,
    });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ id: reg.cafeId, status: "PENDING" });

    const cafe = await adminDb.cafe.findUniqueOrThrow({ where: { id: reg.cafeId }, include: { documents: true } });
    expect(cafe).toMatchObject({ status: "PENDING", name: "Renamed Café", pincode: "577002", fssai: "22333444000222", statusReason: null, gstin: null });
    expect(cafe.phones).toEqual(["+919876501234"]);
    expect(cafe.documents.filter((d) => d.type === "TRADE_LICENCE")).toHaveLength(1);
    expect(cafe.documents.find((d) => d.type === "TRADE_LICENCE")!.storageKey).toBe(doc.key); // replaced
    expect(cafe.documents.some((d) => d.type === "ID_PROOF")).toBe(true); // untouched

    const actions = (await adminDb.auditLog.findMany({ where: { cafeId: reg.cafeId }, orderBy: { createdAt: "asc" } })).map((a) => a.action);
    expect(actions).toEqual(["cafe.submit", "cafe.reject", "cafe.edit", "cafe.resubmit"]);
    expect((await owner.me()).body.cafeStatus).toBe("PENDING");

    // …and it can then be approved like any other registration.
    expect((await admin.post(`/api/admin/cafes/${reg.cafeId}/approve`)).status).toBe(200);
  });

  it("is only possible while REJECTED", async () => {
    const reg = await registerCafe(); created.push(reg.cafeId); // PENDING
    const owner = new Client(); await owner.login(reg.email, PASSWORD);
    const body = { name: "X Café", pincode: "577002", locality: "Area", addressLine: "1 Road", phones: ["9876501234"], fssai: "22333444000222", pan: "ZZZZZ9999Z" };
    expect((await owner.post("/api/v1/cafe/resubmit", body)).status).toBe(409);
    expect((await adminDb.cafe.findUniqueOrThrow({ where: { id: reg.cafeId } })).name).toBe(reg.body.name); // not edited
  });

  it("only the owner can resubmit (not staff, not an APPROVED café's user)", async () => {
    const T = await createApprovedCafe("rs"); created.push(T.cafe.id);
    for (const who of [T.manager, T.cashier]) {
      const c = new Client(); await c.login(who.email, PASSWORD);
      expect((await c.post("/api/v1/cafe/resubmit", {})).status).toBe(403);
    }
  });

  it("validates input and refuses forged document keys", async () => {
    const { owner } = await rejectedCafe();
    const base = { name: "X Café", pincode: "577002", locality: "Area", addressLine: "1 Road", phones: ["9876501234"], fssai: "22333444000222", pan: "ZZZZZ9999Z" };
    expect((await owner.post("/api/v1/cafe/resubmit", { ...base, pincode: "110001" })).status).toBe(422);
    expect((await owner.post("/api/v1/cafe/resubmit", { ...base, fssai: "1" })).status).toBe(422);
    expect((await owner.post("/api/v1/cafe/resubmit", { ...base, tradeLicenceKey: "private/../../.env" })).status).toBe(400);
    expect((await owner.post("/api/v1/cafe/resubmit", { ...base, idProofKey: "private/" + "0".repeat(32) + ".pdf" })).status).toBe(400); // doesn't exist
  });

  it("the resubmit page is only reachable for a REJECTED owner", async () => {
    const { owner } = await rejectedCafe();
    const page = await owner.get("/dashboard/resubmit");
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("renewed one");
    const T = await createApprovedCafe("rs2"); created.push(T.cafe.id);
    const o = new Client(); await o.login(T.owner.email, PASSWORD);
    expect((await o.get("/dashboard/resubmit")).status).toBe(307);
  });
});
