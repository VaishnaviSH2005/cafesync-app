import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { ReceiptView, type Paper } from "@/components/receipt-view";
import { publicReceipt } from "@/server/platform/guest-pay";
import { PrintBar } from "./print-bar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your bill", robots: { index: false, follow: false } };

export default async function ReceiptPage({ params, searchParams }: PageProps<"/receipt/[token]">) {
  const { token } = await params;
  const receipt = await publicReceipt(token);
  if (!receipt) notFound();
  const q = await searchParams;
  const paper: Paper = q.paper === "58" || q.paper === "a4" ? q.paper : "80";
  const qrSvg = receipt.upi ? await QRCode.toString(receipt.upi, { type: "svg", margin: 1 }) : null;

  return (
    <main className="min-h-screen bg-cream-200 px-4 py-6 print:bg-white print:p-0">
      <style>{`@media print { @page { margin: ${paper === "a4" ? "14mm" : "0"}; ${paper === "a4" ? "size: A4;" : `size: ${paper}mm auto;`} } }`}</style>
      <div className="mx-auto mb-4 flex max-w-2xl flex-wrap items-center justify-center gap-2 print:hidden">
        {(["80", "58", "a4"] as const).map((p) => (
          <Link key={p} href={`?paper=${p}`} className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${paper === p ? "bg-cherry-600 text-white" : "bg-card"}`}>{p === "a4" ? "A4" : `${p} mm`}</Link>
        ))}
        <PrintBar billNo={receipt.billNo} cafe={receipt.cafe.name} totalPaise={receipt.totalPaise} />
      </div>
      <ReceiptView r={receipt} paper={paper} qrSvg={qrSvg} />
    </main>
  );
}
