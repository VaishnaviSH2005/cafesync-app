"use client";

import { Copy, LocateFixed, Plus, X } from "lucide-react";
import { useState } from "react";
import { Controller, type UseFormReturn } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CUISINES, DAYS } from "@/schemas/register";
import { Chip, Field, FileDrop, SectionTitle } from "../ui";
import type { FormValues } from "../form-types";

const dayLabel: Record<(typeof DAYS)[number], string> = {
  mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday",
};

export function CafeStep({ form }: { form: UseFormReturn<FormValues> }) {
  const { control, register, watch, setValue, formState: { errors } } = form;
  const lat = watch("latitude");
  const lng = watch("longitude");
  const phones = watch("phones") ?? [];
  const hours = watch("openingHours");
  const [geoMsg, setGeoMsg] = useState<string>();

  function locate() {
    setGeoMsg(undefined);
    if (!navigator.geolocation) return setGeoMsg("Your browser can't share location. Enter coordinates manually.");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setValue("latitude", Number(p.coords.latitude.toFixed(6)), { shouldDirty: true });
        setValue("longitude", Number(p.coords.longitude.toFixed(6)), { shouldDirty: true });
      },
      () => setGeoMsg("Couldn't get your location. Allow location access, or enter coordinates manually."),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  const hasPin = typeof lat === "number" && typeof lng === "number" && !Number.isNaN(lat) && !Number.isNaN(lng);

  return (
    <div className="space-y-8">
      <SectionTitle title="Tell us about your café" sub="This is what guests will see on your menu." />

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Café name" htmlFor="name" error={errors.name?.message}>
          <Input id="name" placeholder="e.g. Kaapi Katte" aria-invalid={!!errors.name} {...register("name")} />
        </Field>
        <Field label="Tagline (optional)" htmlFor="tagline" error={errors.tagline?.message}>
          <Input id="tagline" placeholder="Filter kaapi & benne dose" {...register("tagline")} />
        </Field>
      </div>

      <Controller control={control} name="cuisines" render={({ field }) => (
        <Field label="Cuisine" error={errors.cuisines?.message as string | undefined} hint="Pick all that apply.">
          <div className="flex flex-wrap gap-2">
            {CUISINES.map((c) => (
              <Chip key={c} selected={field.value?.includes(c) ?? false}
                onClick={() => field.onChange(field.value?.includes(c) ? field.value.filter((x) => x !== c) : [...(field.value ?? []), c])}>
                {c}
              </Chip>
            ))}
          </div>
        </Field>
      )} />

      <div className="grid gap-5 sm:grid-cols-2">
        <Controller control={control} name="logoKey" render={({ field }) => (
          <FileDrop kind="logo" accept="image/png,image/jpeg,image/webp" label="Logo" hint="Square works best. PNG, JPG or WebP, up to 2 MB."
            file={field.value ? { key: field.value, fileName: "Logo" } : undefined} error={errors.logoKey?.message}
            onChange={(f) => field.onChange(f?.key ?? "")} />
        )} />
        <Controller control={control} name="coverKey" render={({ field }) => (
          <FileDrop kind="cover" accept="image/png,image/jpeg,image/webp" label="Cover photo (optional)" hint="Wide photo of your café. Up to 4 MB."
            file={field.value ? { key: field.value, fileName: "Cover photo" } : undefined}
            onChange={(f) => field.onChange(f?.key)} />
        )} />
      </div>

      <fieldset className="space-y-5">
        <legend className="mb-1 font-serif text-xl font-semibold">Address</legend>
        <Field label="Street address" htmlFor="addressLine" error={errors.addressLine?.message}>
          <Input id="addressLine" autoComplete="street-address" placeholder="Shop no., building, street" aria-invalid={!!errors.addressLine} {...register("addressLine")} />
        </Field>
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Locality / area" htmlFor="locality" error={errors.locality?.message}>
            <Input id="locality" placeholder="e.g. MCC B Block" aria-invalid={!!errors.locality} {...register("locality")} />
          </Field>
          <Field label="Landmark (optional)" htmlFor="landmark">
            <Input id="landmark" placeholder="Near…" {...register("landmark")} />
          </Field>
          <Field label="PIN code" htmlFor="pincode" error={errors.pincode?.message}>
            <Input id="pincode" inputMode="numeric" maxLength={6} placeholder="577004" aria-invalid={!!errors.pincode} {...register("pincode")} />
          </Field>
        </div>

        <Field label="Location on map (optional)" hint="Helps guests find you. Stand inside your café and tap the button.">
          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="flex flex-wrap items-center gap-3 p-4">
              <Button type="button" variant="outline" size="sm" onClick={locate}><LocateFixed /> Use my current location</Button>
              <div className="flex items-center gap-2">
                <Input aria-label="Latitude" type="number" step="any" placeholder="Latitude" className="h-9 w-32"
                  {...register("latitude", { setValueAs: (v) => (v === "" || v == null ? undefined : Number(v)) })} />
                <Input aria-label="Longitude" type="number" step="any" placeholder="Longitude" className="h-9 w-32"
                  {...register("longitude", { setValueAs: (v) => (v === "" || v == null ? undefined : Number(v)) })} />
              </div>
            </div>
            {geoMsg && <p role="alert" className="px-4 pb-3 text-[13px] font-medium text-destructive">{geoMsg}</p>}
            {hasPin && (
              <iframe title="Café location preview" loading="lazy" className="h-52 w-full border-t"
                src={`https://www.google.com/maps?q=${lat},${lng}&z=17&output=embed`} />
            )}
          </div>
        </Field>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="mb-1 font-serif text-xl font-semibold">Contact & social</legend>
        <Field label="Contact numbers" error={(errors.phones as { message?: string } | undefined)?.message}
          hint="Guests and our team may call these. Add up to 3.">
          <div className="space-y-2">
            {phones.map((_, i) => (
              <div key={i} className="flex gap-2">
                <Input aria-label={`Contact number ${i + 1}`} inputMode="tel" placeholder="98765 43210" {...register(`phones.${i}` as const)} />
                {phones.length > 1 && (
                  <Button type="button" variant="ghost" size="sm" aria-label="Remove number"
                    onClick={() => setValue("phones", phones.filter((__, j) => j !== i), { shouldDirty: true })}><X /></Button>
                )}
              </div>
            ))}
            {phones.length < 3 && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setValue("phones", [...phones, ""], { shouldDirty: true })}>
                <Plus /> Add another number
              </Button>
            )}
            {phones.length === 0 && <Button type="button" variant="outline" size="sm" onClick={() => setValue("phones", [""])}><Plus /> Add a contact number</Button>}
          </div>
        </Field>
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Instagram" htmlFor="instagram"><Input id="instagram" placeholder="@yourcafe" {...register("instagram")} /></Field>
          <Field label="Facebook" htmlFor="facebook"><Input id="facebook" placeholder="facebook.com/yourcafe" {...register("facebook")} /></Field>
          <Field label="Website" htmlFor="website" error={errors.website?.message}><Input id="website" placeholder="https://" aria-invalid={!!errors.website} {...register("website")} /></Field>
        </div>
      </fieldset>

      <fieldset>
        <div className="mb-3 flex items-center justify-between">
          <legend className="font-serif text-xl font-semibold">Opening hours</legend>
          <Button type="button" variant="ghost" size="sm" onClick={() => {
            const mon = hours?.mon; if (!mon) return;
            for (const d of DAYS) setValue(`openingHours.${d}`, { ...mon }, { shouldDirty: true });
          }}><Copy /> Copy Monday to all</Button>
        </div>
        <div className="divide-y rounded-xl border bg-card">
          {DAYS.map((d) => {
            const closed = hours?.[d]?.closed;
            return (
              <div key={d} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <span className="w-24 text-sm font-semibold text-ink-700">{dayLabel[d]}</span>
                <label className="flex items-center gap-2 text-sm text-ink-500">
                  <input type="checkbox" className="size-4 accent-cherry-600" {...register(`openingHours.${d}.closed`)} /> Closed
                </label>
                <div className="ml-auto flex items-center gap-2">
                  <Input aria-label={`${dayLabel[d]} opens`} type="time" disabled={closed} className="h-9 w-32" {...register(`openingHours.${d}.open`)} />
                  <span className="text-ink-400">–</span>
                  <Input aria-label={`${dayLabel[d]} closes`} type="time" disabled={closed} className="h-9 w-32" {...register(`openingHours.${d}.close`)} />
                </div>
              </div>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}
