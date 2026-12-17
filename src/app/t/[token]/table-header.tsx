"use client";

import { MapPin, QrCode } from "lucide-react";
import Link from "next/link";
import { Brand } from "@/components/brand";
import { GuestControls, useT } from "@/components/guest";

export function TableHeader({ cafe, table }: { cafe: { name: string; slug: string; tagline: string | null; logo: string | null }; table: { number: number; label: string | null; zone: string | null } }) {
  const t = useT();
  const name = table.label?.trim() || t("Table {n}", { n: table.number });
  return (
    <header className="bg-gradient-to-b from-cherry-800 to-cherry-700 px-5 pt-5 pb-8 text-white">
      <div className="mx-auto max-w-3xl">
        <div className="flex items-center justify-between gap-3">
          <Link href={`/c/${cafe.slug}`} aria-label={`${cafe.name} home`}><Brand light /></Link>
          <GuestControls />
        </div>
        <div className="mt-6 flex items-center gap-4">
          {cafe.logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cafe.logo} alt="" className="size-16 rounded-xl border-2 border-white/60 bg-white object-cover" />
          )}
          <div className="min-w-0">
            <h1 className="font-serif text-3xl leading-tight font-semibold">{cafe.name}</h1>
            {cafe.tagline && <p className="mt-0.5 flex items-center gap-1.5 text-sm text-white/80"><MapPin className="size-3.5" /> {cafe.tagline}</p>}
          </div>
        </div>
        <div className="mt-6 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 font-semibold text-neutral-900 shadow">
          <QrCode className="size-4" /> {t("You're at {table}", { table: name })}{table.zone ? ` · ${table.zone}` : ""}
        </div>
      </div>
    </header>
  );
}
