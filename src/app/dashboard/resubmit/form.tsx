"use client";

import { Loader2, Send } from "lucide-react";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FileDrop, type UploadedFile } from "@/app/register/ui";
import { resubmitAction, type ResubmitState } from "./actions";

export interface ResubmitDefaults {
  name: string; tagline: string; addressLine: string; locality: string; landmark: string; pincode: string;
  phones: string[]; fssai: string; gstin: string; pan: string;
}

export function ResubmitForm({ d }: { d: ResubmitDefaults }) {
  const [state, action, pending] = useActionState<ResubmitState, FormData>(resubmitAction, {});
  const [licence, setLicence] = useState<UploadedFile>();
  const [idProof, setIdProof] = useState<UploadedFile>();
  const doc = "application/pdf,image/png,image/jpeg";

  return (
    <form action={action} className="space-y-6">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Café name" htmlFor="name"><Input id="name" name="name" defaultValue={d.name} required /></Field>
        <Field label="Tagline" htmlFor="tagline"><Input id="tagline" name="tagline" defaultValue={d.tagline} /></Field>
      </div>
      <Field label="Street address" htmlFor="addressLine"><Input id="addressLine" name="addressLine" defaultValue={d.addressLine} required /></Field>
      <div className="grid gap-5 sm:grid-cols-3">
        <Field label="Locality" htmlFor="locality"><Input id="locality" name="locality" defaultValue={d.locality} required /></Field>
        <Field label="Landmark" htmlFor="landmark"><Input id="landmark" name="landmark" defaultValue={d.landmark} /></Field>
        <Field label="PIN code" htmlFor="pincode"><Input id="pincode" name="pincode" defaultValue={d.pincode} inputMode="numeric" maxLength={6} required /></Field>
      </div>
      <Field label="Contact number" htmlFor="phones"><Input id="phones" name="phones" defaultValue={d.phones[0]} inputMode="tel" required /></Field>
      <div className="grid gap-5 sm:grid-cols-3">
        <Field label="FSSAI number" htmlFor="fssai"><Input id="fssai" name="fssai" defaultValue={d.fssai} inputMode="numeric" maxLength={14} required /></Field>
        <Field label="GSTIN (optional)" htmlFor="gstin"><Input id="gstin" name="gstin" defaultValue={d.gstin} maxLength={15} className="uppercase" /></Field>
        <Field label="PAN" htmlFor="pan"><Input id="pan" name="pan" defaultValue={d.pan} maxLength={10} className="uppercase" required /></Field>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <FileDrop kind="document" accept={doc} label="Replace trade licence (optional)" hint="Only upload if it was the problem." file={licence} onChange={setLicence} />
        <FileDrop kind="document" accept={doc} label="Replace ID proof (optional)" hint="Only upload if it was the problem." file={idProof} onChange={setIdProof} />
      </div>
      <input type="hidden" name="tradeLicenceKey" value={licence?.key ?? ""} />
      <input type="hidden" name="idProofKey" value={idProof?.key ?? ""} />

      {state.error && <p role="alert" className="rounded-lg bg-cherry-50 px-4 py-3 text-sm font-medium text-cherry-800">{state.error}</p>}
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <Send />} Resubmit for approval
      </Button>
    </form>
  );
}
