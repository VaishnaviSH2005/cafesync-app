"use client";

import { BadgeCheck, Eye, EyeOff, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { UseFormReturn } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { normalizeIndianPhone } from "@/lib/phone";
import { Field, SectionTitle } from "../ui";
import type { FormValues } from "../form-types";

function strength(pw: string): { score: number; label: string } {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
  return { score: s, label: ["Too short", "Weak", "Okay", "Good", "Strong"][s] };
}

export function OwnerStep({
  form, verifiedPhone, onVerified,
}: { form: UseFormReturn<FormValues>; verifiedPhone: string | null; onVerified: (phone: string) => void }) {
  const { register, watch, formState: { errors } } = form;
  const phoneRaw = watch("ownerPhone") ?? "";
  const phone = normalizeIndianPhone(phoneRaw);
  const isVerified = !!phone && phone === verifiedPhone;
  const pw = watch("password") ?? "";
  const [showPw, setShowPw] = useState(false);

  // OTP progress is tied to the number it was sent to; editing the number naturally resets it.
  const [sentFor, setSentFor] = useState<string | null>(null);
  const sent = !!phone && sentFor === phone;
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"send" | "verify" | null>(null);
  const [otpErr, setOtpErr] = useState<{ phone: string; message: string }>();
  const otpError = otpErr && otpErr.phone === phone ? otpErr.message : undefined;
  const setOtpError = (message: string | undefined) => setOtpErr(message && phone ? { phone, message } : undefined);
  const [devCode, setDevCode] = useState<string>();
  const [cooldown, setCooldown] = useState(0);
  const [emailError, setEmailError] = useState<string>();

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function post(url: string, body: object) {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error?.message ?? "Something went wrong");
    return json;
  }

  async function sendOtp() {
    if (!phone) return;
    setBusy("send"); setOtpError(undefined);
    try {
      const r = await post("/api/public/otp/send", { phone });
      setSentFor(phone); setCode(""); setCooldown(30); setDevCode(r.devCode);
    } catch (e) { setOtpError((e as Error).message); } finally { setBusy(null); }
  }

  async function verify() {
    if (!phone) return;
    setBusy("verify"); setOtpError(undefined);
    try {
      await post("/api/public/otp/verify", { phone, code });
      onVerified(phone);
    } catch (e) { setOtpError((e as Error).message); } finally { setBusy(null); }
  }

  async function checkEmail(email: string) {
    if (!/^\S+@\S+\.\S+$/.test(email)) return;
    try {
      const r = await post("/api/public/register/check", { email });
      setEmailError(r.emailTaken ? "This email already has an account. Try signing in." : undefined);
    } catch { /* non-blocking; the server re-checks at submit */ }
  }

  const s = strength(pw);

  return (
    <div className="space-y-5">
      <SectionTitle title="Let's start with you" sub="You'll be the owner of this café on CafeOS." />

      <Field label="Your full name" htmlFor="ownerName" error={errors.ownerName?.message}>
        <Input id="ownerName" autoComplete="name" placeholder="e.g. Ravi Kumar" aria-invalid={!!errors.ownerName} {...register("ownerName")} />
      </Field>

      <Field label="Mobile number" htmlFor="ownerPhone" error={errors.ownerPhone?.message}
        hint={isVerified ? undefined : "We'll send a 6-digit code to verify it."}>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[15px] font-semibold text-ink-500">+91</span>
            <Input id="ownerPhone" inputMode="tel" autoComplete="tel-national" placeholder="98765 43210" className="pl-12"
              aria-invalid={!!errors.ownerPhone} {...register("ownerPhone")} />
          </div>
          {isVerified ? (
            <span className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-green-50 px-3.5 text-sm font-semibold text-success">
              <BadgeCheck className="size-4" /> Verified
            </span>
          ) : (
            <Button type="button" variant="outline" disabled={!phone || busy !== null || cooldown > 0} onClick={sendOtp}>
              {busy === "send" && <Loader2 className="animate-spin" />}
              {cooldown > 0 ? `Resend in ${cooldown}s` : sent ? "Resend code" : "Send code"}
            </Button>
          )}
        </div>
        {sent && !isVerified && (
          <div className="mt-3 rounded-xl border bg-card p-4">
            <label htmlFor="otp" className="mb-1.5 block text-sm font-semibold text-ink-700">Enter the 6-digit code</label>
            <div className="flex gap-2">
              <Input id="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} placeholder="••••••"
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="max-w-40 text-center font-mono text-lg tracking-[0.4em]" />
              <Button type="button" disabled={code.length !== 6 || busy !== null} onClick={verify}>
                {busy === "verify" && <Loader2 className="animate-spin" />} Verify
              </Button>
            </div>
            {devCode && (
              <p className="mt-2 text-[13px] text-muted-foreground">
                Dev mode — no SMS gateway connected. Your code is <b className="font-mono text-ink-900">{devCode}</b>.
              </p>
            )}
          </div>
        )}
        {otpError && <p role="alert" className="mt-1.5 text-[13px] font-medium text-destructive">{otpError}</p>}
      </Field>

      <Field label="Email" htmlFor="ownerEmail" error={errors.ownerEmail?.message ?? emailError}>
        <Input id="ownerEmail" type="email" autoComplete="email" placeholder="you@yourcafe.in"
          aria-invalid={!!(errors.ownerEmail || emailError)}
          {...register("ownerEmail", { onBlur: (e) => void checkEmail(e.target.value) })} />
      </Field>

      <Field label="Create a password" htmlFor="password" error={errors.password?.message}
        hint="At least 8 characters with a letter and a number. We never autosave this.">
        <div className="relative">
          <Input id="password" type={showPw ? "text" : "password"} autoComplete="new-password" className="pr-11"
            aria-invalid={!!errors.password} {...register("password")} />
          <button type="button" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? "Hide password" : "Show password"}
            className="absolute top-1/2 right-3 -translate-y-1/2 text-ink-400 hover:text-ink-900">
            {showPw ? <EyeOff className="size-4.5" /> : <Eye className="size-4.5" />}
          </button>
        </div>
        {pw && (
          <div className="mt-2 flex items-center gap-3" aria-live="polite">
            <div className="flex flex-1 gap-1">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className={`h-1.5 flex-1 rounded-full ${i < s.score ? (s.score >= 3 ? "bg-success" : "bg-warning") : "bg-cream-300"}`} />
              ))}
            </div>
            <span className="text-xs font-semibold text-ink-500">{s.label}</span>
          </div>
        )}
      </Field>
    </div>
  );
}
