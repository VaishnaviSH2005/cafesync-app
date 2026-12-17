import type { Metadata } from "next";
import Link from "next/link";
import { requirePage } from "@/server/auth/page-guard";
import { db } from "@/server/db/client";
import { runWithTenant } from "@/server/db/context";
import { listTables, qrFor } from "@/server/owner/tables";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Print QR codes" };
export const dynamic = "force-dynamic";

export default async function QrSheet() {
  const p = await requirePage({ permission: "tables.manage" });
  const { cafe, tables, svgs } = await runWithTenant({ cafeId: p.cafeId!, actorType: "user", actorId: p.userId }, async () => {
    const [cafe, { tables }] = await Promise.all([db.cafe.findFirstOrThrow({ select: { name: true, tagline: true } }), listTables()]);
    const svgs = await Promise.all(tables.map(async (t) => (await qrFor(t.id, "svg")).body as string));
    return { cafe, tables, svgs };
  });

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <Link href="/dashboard/tables" className="text-sm font-semibold text-primary hover:underline">← Back to tables</Link>
          <h1 className="mt-1 font-serif text-3xl font-semibold">QR codes for every table</h1>
          <p className="text-muted-foreground">Print on A4, cut along the cards and place one on each table. Guests scan to see your menu.</p>
        </div>
        <PrintButton />
      </div>

      {tables.length === 0 ? (
        <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">Add tables first, then come back to print their QR codes.</p>
      ) : (
        <div className="grid grid-cols-2 gap-4 print:gap-3 lg:grid-cols-3">
          {tables.map((t, i) => (
            <article key={t.id} className="flex break-inside-avoid flex-col items-center rounded-2xl border-2 border-dashed border-cherry-300 bg-white p-5 text-center print:border-solid print:border-cherry-700">
              <p className="font-serif text-xl font-semibold text-cherry-800">{cafe.name}</p>
              <div className="my-3 size-44 [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: svgs[i] }} />
              <p className="font-serif text-3xl font-semibold">{t.label?.trim() || `Table ${t.number}`}</p>
              <p className="mt-1 text-sm font-semibold text-ink-700">Scan to view the menu</p>
              <p className="text-xs text-ink-500">ಮೆನು ನೋಡಲು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ</p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
