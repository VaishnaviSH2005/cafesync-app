"use client";

import { Controller, type UseFormReturn } from "react-hook-form";
import { Minus, Plus, Printer } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Chip, Field, SectionTitle } from "../ui";
import type { FormValues } from "../form-types";

const printers = [
  { id: "THERMAL_80", title: "Thermal 80mm", sub: "Most counter printers" },
  { id: "THERMAL_58", title: "Thermal 58mm", sub: "Compact receipt printers" },
  { id: "A4", title: "A4 / laser", sub: "Normal office printer" },
] as const;

function Choice({ selected, onClick, title, sub }: { selected: boolean; onClick: () => void; title: string; sub: string }) {
  return (
    <button type="button" role="radio" aria-checked={selected} onClick={onClick}
      className={cn("rounded-xl border p-4 text-left transition-all", selected ? "border-cherry-600 bg-cherry-50 ring-2 ring-cherry-200" : "border-input bg-card hover:bg-cream-200")}>
      <span className="block text-[15px] font-bold text-ink-900">{title}</span>
      <span className="mt-0.5 block text-[13px] text-muted-foreground">{sub}</span>
    </button>
  );
}

export function OpsStep({ form }: { form: UseFormReturn<FormValues> }) {
  const { control, register, formState: { errors } } = form;
  return (
    <div className="space-y-7">
      <SectionTitle title="How does your café run?" sub="We'll set up your billing and tables from this. You can change everything later." />

      <Controller control={control} name="tableCount" render={({ field }) => (
        <Field label="Number of tables" error={errors.tableCount?.message} hint="You'll get a QR code for each one.">
          <div className="inline-flex items-center gap-1 rounded-xl border bg-card p-1">
            <button type="button" aria-label="Fewer tables" onClick={() => field.onChange(Math.max(1, (field.value ?? 1) - 1))}
              className="flex size-10 items-center justify-center rounded-lg hover:bg-cream-200"><Minus className="size-4" /></button>
            <input aria-label="Number of tables" inputMode="numeric" value={field.value ?? ""} className="w-14 bg-transparent text-center font-serif text-xl font-semibold outline-none"
              onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, ""), 10); field.onChange(Number.isNaN(n) ? undefined : Math.min(100, n)); }} />
            <button type="button" aria-label="More tables" onClick={() => field.onChange(Math.min(100, (field.value ?? 0) + 1))}
              className="flex size-10 items-center justify-center rounded-lg hover:bg-cream-200"><Plus className="size-4" /></button>
          </div>
        </Field>
      )} />

      <Controller control={control} name="services" render={({ field }) => (
        <Field label="Services you offer" error={errors.services?.message as string | undefined}>
          <div className="flex flex-wrap gap-2">
            {([["DINE_IN", "Dine-in"], ["TAKEAWAY", "Takeaway"]] as const).map(([id, label]) => (
              <Chip key={id} selected={field.value?.includes(id) ?? false}
                onClick={() => field.onChange(field.value?.includes(id) ? field.value.filter((x) => x !== id) : [...(field.value ?? []), id])}>
                {label}
              </Chip>
            ))}
          </div>
        </Field>
      )} />

      <Controller control={control} name="gstInclusive" render={({ field }) => (
        <Field label="How are your menu prices written?">
          <div role="radiogroup" className="grid gap-3 sm:grid-cols-2">
            <Choice selected={field.value} onClick={() => field.onChange(true)} title="GST included" sub="₹100 on the menu = ₹100 on the bill" />
            <Choice selected={!field.value} onClick={() => field.onChange(false)} title="GST extra" sub="₹100 on the menu + GST on the bill" />
          </div>
        </Field>
      )} />

      <Field label="Service charge (%)" htmlFor="serviceChargePct" error={errors.serviceChargePct?.message} hint="Enter 0 if you don't charge one. Max 20%.">
        <Input id="serviceChargePct" type="number" step="0.5" min={0} max={20} className="max-w-32"
          {...register("serviceChargePct", { valueAsNumber: true })} />
      </Field>

      <Controller control={control} name="printerType" render={({ field }) => (
        <Field label="Bill printer">
          <div role="radiogroup" className="grid gap-3 sm:grid-cols-3">
            {printers.map((p) => <Choice key={p.id} selected={field.value === p.id} onClick={() => field.onChange(p.id)} title={p.title} sub={p.sub} />)}
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-[13px] text-muted-foreground"><Printer className="size-3.5" /> No printer yet? You can still print from the browser.</p>
        </Field>
      )} />
    </div>
  );
}
