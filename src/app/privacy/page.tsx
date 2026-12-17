import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/brand";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function Page() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <Link href="/"><Brand /></Link>
      <h1 className="mt-10 font-serif text-4xl font-semibold">Privacy Policy</h1>
      <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        This is a short working draft. It must be reviewed by a legal professional before CafeOS is offered to paying customers.
      </p>
      <div className="mt-6 space-y-4 text-[15px] leading-relaxed text-ink-700">
        {[
          "We collect the details you give during registration (owner and café details, business identifiers and uploaded documents) to verify and operate your café on CafeOS.",
          "Uploaded documents are stored privately and are visible only to the CafeOS verification team.",
          "Guests' names and phone numbers are collected only if a café enables it, and belong to that café.",
          "You can ask us to export or delete your café's data at any time.",
        ].map((t) => <p key={t}>{t}</p>)}
      </div>
    </main>
  );
}
