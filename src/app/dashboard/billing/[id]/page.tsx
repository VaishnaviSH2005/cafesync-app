import type { Metadata } from "next";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { upiDetails } from "@/lib/addons";
import { upiLink } from "@/lib/billing";
import { cafeSettings } from "@/lib/cafe-settings";
import { requirePage } from "@/server/auth/page-guard";
import { db } from "@/server/db/client";
import { runWithTenant } from "@/server/db/context";
import { billingFloor, billScreen } from "@/server/owner/billing";
import { publicUrl } from "@/server/storage";
import { BillScreen } from "./bill-screen";

export const metadata: Metadata = { title: "Bill" };
export const dynamic = "force-dynamic";

export default async function BillPage({ params }: PageProps<"/dashboard/billing/[id]">) {
  const p = await requirePage({ permission: "billing.collect" });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const data = await runWithTenant({ cafeId: p.cafeId!, actorType: "user", actorId: p.userId }, async () => {
    const screen = await billScreen(id).catch(() => null);
    if (!screen) return null;
    const floor = await billingFloor();
    const cafe = await db.cafe.findFirstOrThrow({ select: { name: true, settings: true, featureFlags: true } });
    const due = screen.bill ? screen.bill.totalPaise - screen.bill.paidPaise : 0;
    const qr = screen.upiId && due > 0
      ? await QRCode.toString(upiLink({ vpa: screen.upiId, payee: cafe.name, amountPaise: due, note: `Bill ${screen.bill!.billNo}` }), { type: "svg", margin: 1 })
      : null;
    return {
      screen, qr,
      scanner: due > 0 ? publicUrl(upiDetails(cafeSettings(cafe.settings).billing, cafe.featureFlags).upiQrKey) : null,
      freeTables: floor.freeTables,
      others: floor.open.filter((s) => s.id !== id).map((s) => ({ id: s.id, name: s.table.name })),
    };
  });
  if (!data) notFound();

  return (
    <BillScreen {...JSON.parse(JSON.stringify(data))}
      can={{ discount: p.permissions.has("billing.discount"), cancel: p.permissions.has("orders.cancel"), manage: p.permissions.has("orders.manage") }} />
  );
}
