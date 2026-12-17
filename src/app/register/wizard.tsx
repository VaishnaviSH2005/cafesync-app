"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, CloudOff, Loader2, Send } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { normalizeIndianPhone } from "@/lib/phone";
import { emptyDraft } from "@/schemas/register";
import { submitRegistrationAction } from "./actions";
import { stepSchemas, stepTitles, type FormValues } from "./form-types";
import { CafeStep } from "./steps/cafe-step";
import { LegalStep } from "./steps/legal-step";
import { OpsStep } from "./steps/ops-step";
import { OwnerStep } from "./steps/owner-step";
import { ReviewStep } from "./steps/review-step";
import { Stepper } from "./ui";

const defaults: FormValues = { ...(emptyDraft as FormValues), password: "", acceptTerms: false };
const LAST = stepTitles.length - 1;

type SaveState = "idle" | "saving" | "saved" | "error";

export function RegisterWizard() {
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const stepRef = useRef(0);
  const [ready, setReady] = useState(false);
  const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);
  const [save, setSave] = useState<SaveState>("idle");
  const [submitError, setSubmitError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const form = useForm<FormValues>({
    defaultValues: defaults,
    mode: "onTouched",
    // One resolver, switched by the current step so each page validates only its own fields.
    resolver: ((values, ctx, opts) =>
      (zodResolver(stepSchemas[stepRef.current] as never) as unknown as Resolver<FormValues>)(values, ctx, opts)) as Resolver<FormValues>,
  });

  // ── restore an in-progress registration ──
  useEffect(() => {
    let alive = true;
    fetch("/api/public/register/draft")
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        form.reset({ ...defaults, ...d.values, password: "", acceptTerms: false });
        setVerifiedPhone(d.verifiedPhone ?? null);
        const s = Math.min(Number(d.step) || 0, LAST);
        stepRef.current = s;
        setStep(s);
      })
      .catch(() => undefined)
      .finally(() => alive && setReady(true));
    return () => { alive = false; };
  }, [form]);

  // ── debounced autosave (never includes password or terms) ──
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const persist = useCallback(async (stepNow: number) => {
    const { password, acceptTerms, ...values } = form.getValues();
    void password; void acceptTerms;
    setSave("saving");
    try {
      const res = await fetch("/api/public/register/draft", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ values, step: stepNow }),
      });
      if (!res.ok) throw new Error();
      setSave("saved");
    } catch { setSave("error"); }
  }, [form]);

  useEffect(() => {
    if (!ready) return;
    const unsubscribe = form.subscribe({
      formState: { values: true },
      callback: () => {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => void persist(stepRef.current), 900);
      },
    });
    return () => { unsubscribe(); clearTimeout(timer.current); };
  }, [form, persist, ready]);

  const goTo = useCallback((i: number, direction?: number) => {
    setDir(direction ?? (i > stepRef.current ? 1 : -1));
    stepRef.current = i;
    setStep(i);
    setSubmitError(undefined);
    void persist(i);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [persist]);

  async function next() {
    stepRef.current = step;
    const ok = await form.trigger();
    if (!ok) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"], [role="alert"]')?.scrollIntoView({ block: "center", behavior: "smooth" }));
      return;
    }
    if (step === 0) {
      const phone = normalizeIndianPhone(form.getValues("ownerPhone"));
      if (!phone || phone !== verifiedPhone) {
        form.setError("ownerPhone", { message: "Verify your phone number with the code we send you." });
        return;
      }
    }
    goTo(step + 1);
  }

  function submit() {
    stepRef.current = LAST;
    void form.trigger().then((ok) => {
      if (!ok) return;
      startTransition(async () => {
        const res = await submitRegistrationAction(form.getValues());
        if (res?.error) {
          setSubmitError(res.error);
          if (res.step !== undefined && res.step !== LAST) goTo(res.step, -1);
          if (res.step === 0) setSubmitError(res.error);
        }
      });
    });
  }

  if (!ready) {
    return <div className="flex min-h-[60vh] items-center justify-center text-ink-400"><Loader2 className="size-6 animate-spin" /></div>;
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-5 pb-32 sm:px-6">
      <header className="flex items-center justify-between py-6">
        <Link href="/"><Brand /></Link>
        <p className="text-sm text-muted-foreground">
          Already registered? <Link href="/login" className="font-semibold text-primary hover:underline">Sign in</Link>
        </p>
      </header>

      <Stepper steps={stepTitles} current={step} onJump={(i) => goTo(i)} />

      <div className="mt-2 flex h-6 items-center justify-end text-[13px] text-muted-foreground" aria-live="polite">
        {save === "saving" && <span className="inline-flex items-center gap-1.5"><Loader2 className="size-3.5 animate-spin" /> Saving…</span>}
        {save === "saved" && <span className="inline-flex items-center gap-1.5"><Check className="size-3.5 text-success" /> Draft saved — you can come back anytime</span>}
        {save === "error" && <span className="inline-flex items-center gap-1.5 text-destructive"><CloudOff className="size-3.5" /> Couldn&apos;t save draft</span>}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); if (step === LAST) submit(); else void next(); }} noValidate
        className="mt-3 overflow-hidden rounded-2xl border bg-card p-6 shadow-card sm:p-9">
        <AnimatePresence mode="wait" initial={false} custom={dir}>
          <motion.div key={step} custom={dir}
            initial={{ opacity: 0, x: dir * 28 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: dir * -28 }}
            transition={{ duration: 0.22, ease: "easeOut" }}>
            {step === 0 && <OwnerStep form={form} verifiedPhone={verifiedPhone} onVerified={(p) => { setVerifiedPhone(p); form.clearErrors("ownerPhone"); }} />}
            {step === 1 && <CafeStep form={form} />}
            {step === 2 && <LegalStep form={form} />}
            {step === 3 && <OpsStep form={form} />}
            {step === 4 && <ReviewStep form={form} goTo={(i) => goTo(i, -1)} error={submitError} />}
          </motion.div>
        </AnimatePresence>

        <div className="fixed inset-x-0 bottom-0 z-10 border-t bg-card/95 backdrop-blur sm:static sm:mt-10 sm:border-0 sm:bg-transparent sm:backdrop-blur-none">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-5 py-3.5 sm:p-0">
            <Button type="button" variant="ghost" onClick={() => goTo(step - 1)} disabled={step === 0 || pending} className={step === 0 ? "invisible" : ""}>
              <ArrowLeft /> Back
            </Button>
            {step < LAST ? (
              <Button type="submit" size="lg">Continue <ArrowRight /></Button>
            ) : (
              <Button type="submit" size="lg" disabled={pending}>
                {pending ? <Loader2 className="animate-spin" /> : <Send />} {pending ? "Submitting…" : "Submit for approval"}
              </Button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
