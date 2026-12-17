"use client";

import { ShieldCheck } from "lucide-react";
import { Controller, type UseFormReturn } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Field, FileDrop, SectionTitle } from "../ui";
import type { FormValues } from "../form-types";

const DOC_ACCEPT = "application/pdf,image/png,image/jpeg";

export function LegalStep({ form }: { form: UseFormReturn<FormValues> }) {
  const { control, register, formState: { errors } } = form;
  return (
    <div className="space-y-6">
      <SectionTitle title="Legal & business details" sub="Our team verifies these before approving your café." />

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="FSSAI licence number" htmlFor="fssai" error={errors.fssai?.message} hint="14 digits, printed on your FSSAI certificate.">
          <Input id="fssai" inputMode="numeric" maxLength={14} placeholder="11222333000111" aria-invalid={!!errors.fssai} {...register("fssai")} />
        </Field>
        <Field label="PAN" htmlFor="pan" error={errors.pan?.message}>
          <Input id="pan" maxLength={10} placeholder="ABCDE1234F" className="uppercase" aria-invalid={!!errors.pan}
            {...register("pan", { setValueAs: (v: string) => v?.toUpperCase() })} />
        </Field>
      </div>
      <Field label="GSTIN (optional)" htmlFor="gstin" error={errors.gstin?.message} hint="Leave empty if you're not GST-registered. We check the format.">
        <Input id="gstin" maxLength={15} placeholder="29ABCDE1234F1Z5" className="max-w-sm uppercase" aria-invalid={!!errors.gstin}
          {...register("gstin", { setValueAs: (v: string) => v?.toUpperCase() })} />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Controller control={control} name="tradeLicenceKey" render={({ field }) => (
          <FileDrop kind="document" accept={DOC_ACCEPT} label="Trade licence" hint="PDF, JPG or PNG, up to 5 MB."
            file={field.value ? { key: field.value, fileName: "Trade licence" } : undefined} error={errors.tradeLicenceKey?.message}
            onChange={(f) => field.onChange(f?.key ?? "")} />
        )} />
        <Controller control={control} name="idProofKey" render={({ field }) => (
          <FileDrop kind="document" accept={DOC_ACCEPT} label="Owner ID proof" hint="Aadhaar, voter ID, driving licence or passport."
            file={field.value ? { key: field.value, fileName: "ID proof" } : undefined} error={errors.idProofKey?.message}
            onChange={(f) => field.onChange(f?.key ?? "")} />
        )} />
      </div>

      <p className="flex items-start gap-2.5 rounded-xl bg-cream-200 p-4 text-[13px] leading-relaxed text-ink-700">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-cherry-700" />
        Your documents are stored privately and shown only to the CafeOS verification team through short-lived links. They are never visible to guests.
      </p>
    </div>
  );
}
