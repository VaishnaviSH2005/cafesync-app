"use client";

import { Loader2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";

/**
 * Button that opens a modal asking for a reason before submitting a server action.
 * `action` receives FormData including `reason` plus any hidden `fields`.
 */
export function ReasonDialog({
  trigger, title, description, confirmLabel, action, fields = {}, variant = "destructive", triggerVariant = "outline", size = "md",
}: {
  trigger: ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  action: (formData: FormData) => Promise<void>;
  fields?: Record<string, string | string[]>;
  variant?: ButtonProps["variant"];
  triggerVariant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");

  return (
    <>
      <Button type="button" variant={triggerVariant} size={size} onClick={() => ref.current?.showModal()}>{trigger}</Button>
      <dialog ref={ref} onClose={() => setReason("")}
        className="m-auto w-[min(92vw,30rem)] rounded-2xl border bg-card p-0 text-foreground shadow-pop backdrop:bg-ink-900/50 backdrop:backdrop-blur-[2px]">
        <form
          action={async (fd) => {
            setBusy(true);
            try { await action(fd); ref.current?.close(); } finally { setBusy(false); }
          }}
          className="p-6"
        >
          <h2 className="font-serif text-2xl font-semibold">{title}</h2>
          <p className="mt-1.5 text-[15px] text-muted-foreground">{description}</p>
          {Object.entries(fields).flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map((x) => <input key={`${k}${x}`} type="hidden" name={k} value={x} />))}
          <label htmlFor="reason" className="mt-5 mb-1.5 block text-sm font-semibold text-ink-700">Reason</label>
          <textarea id="reason" name="reason" required minLength={5} maxLength={500} rows={4} value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder="Be specific so the owner knows what to fix…"
            className="w-full rounded-lg border border-input bg-card p-3 text-[15px] focus-visible:border-cherry-400 focus-visible:ring-4 focus-visible:ring-cherry-100 focus-visible:outline-none" />
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => ref.current?.close()}>Cancel</Button>
            <Button type="submit" variant={variant} disabled={busy || reason.trim().length < 5}>
              {busy && <Loader2 className="animate-spin" />} {confirmLabel}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
