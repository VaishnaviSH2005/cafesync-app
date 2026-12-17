"use client";

import { Check, Copy, KeyRound, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { resetPasswordAction } from "@/app/admin/actions";

/** Confirm → reset → show the temporary password exactly once. */
export function ResetPassword({ cafeId, ownerEmail }: { cafeId: string; ownerEmail: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [temp, setTemp] = useState<string>();
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState(false);

  async function run() {
    setBusy(true); setError(undefined);
    try {
      const fd = new FormData(); fd.set("cafeId", cafeId);
      setTemp((await resetPasswordAction(fd)).tempPassword);
    } catch { setError("Couldn't reset the password. Try again."); } finally { setBusy(false); }
  }
  const close = () => { ref.current?.close(); setTemp(undefined); setError(undefined); setCopied(false); };

  return (
    <>
      <Button type="button" variant="outline" onClick={() => ref.current?.showModal()}><KeyRound /> Reset owner password</Button>
      <dialog ref={ref} onClose={close} className="m-auto w-[min(92vw,28rem)] rounded-2xl border bg-card p-6 text-foreground shadow-pop backdrop:bg-ink-900/50">
        <h2 className="font-serif text-2xl font-semibold">Reset owner password</h2>
        {!temp ? (
          <>
            <p className="mt-1.5 text-[15px] text-muted-foreground">
              This signs <b>{ownerEmail}</b> out everywhere and generates a one-time password. You&apos;ll see it once — share it securely.
            </p>
            {error && <p role="alert" className="mt-3 text-sm font-medium text-destructive">{error}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" type="button" onClick={close}>Cancel</Button>
              <Button type="button" onClick={run} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Reset password</Button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-1.5 text-[15px] text-muted-foreground">Copy this now — it won&apos;t be shown again.</p>
            <div className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-cream-200 px-4 py-3">
              <code className="font-mono text-lg font-bold tracking-wider">{temp}</code>
              <Button type="button" size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(temp); setCopied(true); }}>
                {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <div className="mt-5 flex justify-end"><Button type="button" onClick={close}>Done</Button></div>
          </>
        )}
      </dialog>
    </>
  );
}
