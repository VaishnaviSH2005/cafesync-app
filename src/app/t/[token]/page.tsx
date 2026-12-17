import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { GuestShell } from "@/components/guest";
import { brandColor } from "@/lib/color";
import { scanTable } from "@/server/platform/ordering";
import { TableHeader } from "./table-header";
import { TableOrdering } from "./table-ordering";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/t/[token]">): Promise<Metadata> {
  const { token } = await params;
  // Each table installs as its own little app that opens straight onto this menu.
  return { title: "Menu & ordering", robots: { index: false, follow: false }, manifest: `/t/${token}/manifest.webmanifest` };
}

export async function generateViewport({ params }: PageProps<"/t/[token]">): Promise<Viewport> {
  const { token } = await params;
  const data = await scanTable(token).catch(() => null);
  return { themeColor: brandColor(data?.cafe.accent) };
}

/** Landing page for the QR code stuck on a table: browse the menu, order, pay and rate. */
export default async function TableLanding({ params }: PageProps<"/t/[token]">) {
  const { token } = await params;
  const data = await scanTable(token).catch(() => null);
  if (!data) notFound();

  return (
    <GuestShell accent={data.cafe.accent} className="min-h-screen pb-12">
      <TableHeader cafe={data.cafe} table={data.table} />
      <main className="mx-auto max-w-3xl px-5 py-8">
        <TableOrdering token={token} menu={data.menu} ordering={data.ordering} pairings={data.pairings} />
      </main>
    </GuestShell>
  );
}
