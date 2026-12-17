import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/brand";

export const metadata: Metadata = { title: "Terms of Service" };

export default function Page() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <Link href="/"><Brand /></Link>
      <h1 className="mt-10 font-serif text-4xl font-semibold">Terms of Service</h1>
      <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        This is a short working draft. It must be reviewed by a legal professional before CafeOS is offered to paying customers.
      </p>
      <div className="mt-6 space-y-4 text-[15px] leading-relaxed text-ink-700">
        {[
          "CafeOS provides software for cafés and restaurants to take orders, manage menus and tables, and issue bills.",
          "Each café is responsible for the accuracy of its menu, prices, taxes and the legal documents it submits.",
          "We may reject, suspend or remove a café that submits false information or misuses the service.",
          "The service is provided as-is; fees, plans and limits are shown in your dashboard.",
        ].map((t) => <p key={t}>{t}</p>)}
      </div>
    </main>
  );
}
