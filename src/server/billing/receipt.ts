import { upiDetails } from "@/lib/addons";
import { upiLink } from "@/lib/billing";
import { cafeSettings } from "@/lib/cafe-settings";
import type { Receipt, ReceiptItem } from "@/lib/receipt";
import { db } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { publicUrl } from "@/server/storage";

export const tableName = (t: { number: number; label: string | null }) => t.label?.trim() || `Table ${t.number}`;

/** Assemble the printable receipt for a bill (tenant context required). */
export async function buildReceipt(billId: string): Promise<Receipt> {
  const bill = await db.bill.findFirst({
    where: { id: billId },
    include: {
      coupon: { select: { code: true } },
      payments: { where: { status: "SUCCEEDED" }, orderBy: { createdAt: "asc" } },
      session: { include: { table: { select: { number: true, label: true } } } },
    },
  });
  if (!bill) throw ApiError.notFound("Bill not found");
  const [cafe, rows] = await Promise.all([
    db.cafe.findFirstOrThrow(),
    db.orderItem.findMany({
      where: { status: { not: "CANCELLED" }, order: { sessionId: bill.sessionId, status: { notIn: ["CANCELLED", "PENDING_CONFIRMATION"] } } },
      orderBy: { createdAt: "asc" },
      include: { modifiers: { select: { nameSnapshot: true } } },
    }),
  ]);

  // The same dish ordered twice reads as one line of two.
  const merged = new Map<string, ReceiptItem>();
  for (const r of rows) {
    const detail = [r.variantSnapshot, ...r.modifiers.map((m) => m.nameSnapshot)].filter(Boolean).join(", ") || null;
    const unit = r.unitPricePaise + r.modifiersPaise;
    const key = `${r.nameSnapshot}|${detail}|${unit}`;
    const prev = merged.get(key);
    if (prev) { prev.qty += r.quantity; prev.totalPaise += r.lineTotalPaise; }
    else merged.set(key, { name: r.nameSnapshot, detail, qty: r.quantity, unitPaise: unit, totalPaise: r.lineTotalPaise });
  }

  const settings = cafeSettings(cafe.settings);
  const due = bill.totalPaise - bill.paidPaise;
  return {
    cafe: {
      name: cafe.name,
      address: [cafe.addressLine, cafe.locality, cafe.city, cafe.pincode].filter(Boolean).join(", "),
      phone: cafe.phones[0] ?? null,
      gstin: cafe.gstin,
      fssai: cafe.fssai,
      logo: publicUrl(cafe.logoUrl),
      accent: cafe.accentColor,
    },
    billNo: bill.billNo,
    status: bill.status,
    dateIso: (bill.paidAt ?? bill.createdAt).toISOString(),
    table: tableName(bill.session.table),
    customerName: bill.customerName,
    items: [...merged.values()],
    gstInclusive: cafe.gstInclusive,
    subtotalPaise: bill.subtotalPaise,
    discountPaise: bill.discountPaise,
    couponCode: bill.coupon?.code ?? null,
    serviceChargePaise: bill.serviceChargePaise,
    taxBreakup: bill.taxBreakup as Receipt["taxBreakup"],
    roundOffPaise: bill.roundOffPaise,
    tipPaise: bill.tipPaise,
    totalPaise: bill.totalPaise,
    paidPaise: bill.paidPaise,
    payments: bill.payments.map((p) => ({ mode: p.mode, amountPaise: p.amountPaise })),
    upi: bill.status === "OPEN" && due > 0 && upiDetails(settings.billing, cafe.featureFlags).upiId ? upiLink({ vpa: settings.billing.upiId, payee: cafe.name, amountPaise: due, note: `Bill ${bill.billNo}` }) : null,
    footer: settings.billing.footerNote,
  };
}
