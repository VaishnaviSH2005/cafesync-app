import { createHash, randomBytes } from "node:crypto";
import type { PrinterKind } from "@/generated/prisma/enums";
import { cafeSettings } from "@/lib/cafe-settings";
import { kotEscpos, receiptEscpos, testEscpos, type PaperWidth } from "@/lib/receipt";
import type { PrinterInput } from "@/schemas/billing";
import { db, tenantTx } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { buildReceipt, tableName } from "./receipt";

const widthOf = (kind: PrinterKind): PaperWidth => (kind === "THERMAL_58" ? 58 : 80);
export const hashAgentToken = (t: string) => createHash("sha256").update(t).digest("hex");

const agentPrinters = (purpose: "BILL" | "KITCHEN") => db.printerConfig.findMany({ where: { purpose, connection: "AGENT", agentTokenHash: { not: null } }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });

const queue = (printerId: string, kind: "BILL" | "KOT" | "TEST", data: Buffer) => db.printJob.create({ data: { printerId, kind, data: data.toString("base64") }, select: { id: true } });

/** Send a bill to the counter printer. Returns false when no agent printer is set up. */
export async function queueBillPrint(billId: string) {
  const [printer] = await agentPrinters("BILL");
  if (!printer) return false;
  await queue(printer.id, "BILL", receiptEscpos(await buildReceipt(billId), widthOf(printer.kind)));
  return true;
}

/** Kitchen order ticket for an order the kitchen has to start on. */
export async function queueKot(orderId: string) {
  const printers = await agentPrinters("KITCHEN");
  if (!printers.length) return false;
  const cafe = await db.cafe.findFirstOrThrow({ select: { settings: true } });
  if (!cafeSettings(cafe.settings).billing.autoPrintKot) return false;
  const order = await db.order.findFirst({
    where: { id: orderId, status: "NEW" },
    include: { items: { orderBy: { createdAt: "asc" }, include: { modifiers: true } }, session: { include: { table: true } } },
  });
  if (!order) return false;
  const ticket = {
    orderNo: order.orderNo, table: tableName(order.session.table), dateIso: order.createdAt.toISOString(), note: order.note,
    items: order.items.map((i) => ({ qty: i.quantity, name: i.nameSnapshot, detail: [i.variantSnapshot, ...i.modifiers.map((m) => m.nameSnapshot)].filter(Boolean).join(", ") || null, note: i.note })),
  };
  for (const p of printers) await queue(p.id, "KOT", kotEscpos(ticket, widthOf(p.kind)));
  return true;
}

/** Printing is a convenience: it must never make an order or a payment fail. */
export async function tryPrint(job: () => Promise<unknown>) {
  try { await job(); } catch (e) { console.error("[print]", e); }
}

// ── Printer setup ──
const view = (p: { id: string; name: string; kind: PrinterKind; connection: string; purpose: string; isDefault: boolean; agentTokenHash: string | null; lastSeenAt: Date | null }) => ({
  id: p.id, name: p.name, kind: p.kind, connection: p.connection, purpose: p.purpose, isDefault: p.isDefault,
  paired: !!p.agentTokenHash, lastSeenAt: p.lastSeenAt?.toISOString() ?? null,
});

export async function listPrinters() {
  return (await db.printerConfig.findMany({ orderBy: { createdAt: "asc" } })).map(view);
}

export async function savePrinter(input: PrinterInput, id?: string) {
  const row = await tenantTx(async (tx) => {
    if (input.isDefault) await tx.printerConfig.updateMany({ where: { purpose: input.purpose }, data: { isDefault: false } });
    if (!id) {
      if ((await tx.printerConfig.count()) >= 10) throw ApiError.conflict("You can set up at most 10 printers");
      return tx.printerConfig.create({ data: input });
    }
    const r = await tx.printerConfig.updateMany({ where: { id }, data: input });
    if (!r.count) throw ApiError.notFound("Printer not found");
    return tx.printerConfig.findFirstOrThrow({ where: { id } });
  });
  return view(row);
}

export async function deletePrinter(id: string) {
  const r = await db.printerConfig.deleteMany({ where: { id } });
  if (!r.count) throw ApiError.notFound("Printer not found");
}

/** New pairing code for the print agent. Shown once; only its hash is kept. */
export async function pairPrinter(id: string) {
  const token = `cpa_${randomBytes(24).toString("base64url")}`;
  const r = await db.printerConfig.updateMany({ where: { id }, data: { agentTokenHash: hashAgentToken(token), connection: "AGENT", lastSeenAt: null } });
  if (!r.count) throw ApiError.notFound("Printer not found");
  return { token };
}

export async function testPrint(id: string) {
  const p = await db.printerConfig.findFirst({ where: { id } });
  if (!p) throw ApiError.notFound("Printer not found");
  if (!p.agentTokenHash) throw ApiError.conflict("Pair this printer with the print agent first");
  const cafe = await db.cafe.findFirstOrThrow({ select: { name: true } });
  return queue(p.id, "TEST", testEscpos(cafe.name, p.name, widthOf(p.kind)));
}
