"use client";

import { Pencil } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { UseFormReturn } from "react-hook-form";
import { DAYS } from "@/schemas/register";
import { SectionTitle } from "../ui";
import type { FormValues } from "../form-types";

function Card({ title, onEdit, children }: { title: string; onEdit: () => void; children: ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-5 shadow-card">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-serif text-lg font-semibold">{title}</h3>
        <button type="button" onClick={onEdit} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
          <Pencil className="size-3.5" /> Edit
        </button>
      </div>
      <dl className="grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2">{children}</dl>
    </section>
  );
}
const Row = ({ k, v }: { k: string; v?: ReactNode }) => (
  <div><dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{k}</dt><dd className="mt-0.5 font-medium text-ink-900">{v || "—"}</dd></div>
);

export function ReviewStep({ form, goTo, error }: { form: UseFormReturn<FormValues>; goTo: (i: number) => void; error?: string }) {
  const v = form.getValues();
  const open = DAYS.filter((d) => !v.openingHours?.[d]?.closed);
  const sample = v.openingHours?.mon;
  return (
    <div className="space-y-4">
      <SectionTitle title="Review & submit" sub="Check everything once. Our team usually reviews new cafés within one working day." />
      <Card title="Owner" onEdit={() => goTo(0)}>
        <Row k="Name" v={v.ownerName} /><Row k="Phone" v={v.ownerPhone} /><Row k="Email" v={v.ownerEmail} />
      </Card>
      <Card title="Café" onEdit={() => goTo(1)}>
        <Row k="Name" v={v.name} /><Row k="Cuisine" v={v.cuisines?.join(", ")} />
        <Row k="Address" v={[v.addressLine, v.locality, v.pincode].filter(Boolean).join(", ")} />
        <Row k="Contact" v={v.phones?.filter(Boolean).join(", ")} />
        <Row k="Open" v={`${open.length} days${sample && !sample.closed ? ` · ${sample.open}–${sample.close}` : ""}`} />
        <Row k="Map pin" v={v.latitude != null && v.longitude != null ? "Added" : "Not added"} />
      </Card>
      <Card title="Legal" onEdit={() => goTo(2)}>
        <Row k="FSSAI" v={v.fssai} /><Row k="PAN" v={v.pan} /><Row k="GSTIN" v={v.gstin} />
        <Row k="Documents" v={v.tradeLicenceKey && v.idProofKey ? "Trade licence & ID proof uploaded" : "Missing"} />
      </Card>
      <Card title="Operations" onEdit={() => goTo(3)}>
        <Row k="Tables" v={v.tableCount} /><Row k="Services" v={v.services?.map((s) => (s === "DINE_IN" ? "Dine-in" : "Takeaway")).join(", ")} />
        <Row k="Pricing" v={v.gstInclusive ? "GST included in prices" : "GST added on bill"} /><Row k="Service charge" v={`${v.serviceChargePct ?? 0}%`} />
      </Card>

      <label className="flex items-start gap-3 rounded-xl border bg-card p-4 text-sm">
        <input type="checkbox" className="mt-0.5 size-4.5 accent-cherry-600" {...form.register("acceptTerms")} />
        <span>
          I confirm the details above are correct and I agree to the{" "}
          <Link href="/terms" className="font-semibold text-primary hover:underline">Terms of Service</Link> and{" "}
          <Link href="/privacy" className="font-semibold text-primary hover:underline">Privacy Policy</Link>.
        </span>
      </label>
      {form.formState.errors.acceptTerms && <p role="alert" className="text-[13px] font-medium text-destructive">{form.formState.errors.acceptTerms.message}</p>}
      {error && <p role="alert" className="rounded-lg bg-cherry-50 px-4 py-3 text-sm font-medium text-cherry-800">{error}</p>}
    </div>
  );
}
