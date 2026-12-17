"use client";

import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, ImagePlus, Loader2, X, XCircle } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { uploadImage, imageUrl } from "@/lib/api-client";
import { cn } from "@/lib/utils";

// ── Toasts ──────────────────────────────────────────────────────────────────
type Toast = { id: number; kind: "ok" | "err"; text: string };
const ToastCtx = createContext<(kind: Toast["kind"], text: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast["kind"], text: string) => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s.slice(-3), { id, kind, text }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), kind === "err" ? 6000 : 3000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[min(92vw,380px)] flex-col gap-2" aria-live="polite">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div key={t.id} layout initial={{ opacity: 0, y: 16, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, x: 40 }}
              className={cn("pointer-events-auto flex items-start gap-3 rounded-xl border bg-card px-4 py-3 text-sm font-medium shadow-lg", t.kind === "err" ? "border-cherry-300" : "border-green-300")}>
              {t.kind === "ok" ? <CheckCircle2 className="mt-0.5 size-4.5 shrink-0 text-success" /> : <XCircle className="mt-0.5 size-4.5 shrink-0 text-destructive" />}
              <span>{t.text}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

// ── Modal / drawer ──────────────────────────────────────────────────────────
export function Modal({ open, onClose, title, children, wide, side }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean; side?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <div className={cn("fixed inset-0 z-50 flex", side ? "justify-end" : "items-end justify-center p-0 sm:items-center sm:p-6")}>
          <motion.div className="absolute inset-0 bg-ink-900/50 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
            initial={side ? { x: "100%" } : { y: 40, opacity: 0, scale: 0.98 }} animate={side ? { x: 0 } : { y: 0, opacity: 1, scale: 1 }} exit={side ? { x: "100%" } : { y: 40, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 36 }}
            className={cn("relative flex max-h-[92vh] w-full flex-col overflow-hidden bg-card shadow-2xl outline-none", side ? "h-full max-w-xl" : cn("rounded-t-2xl sm:rounded-2xl", wide ? "max-w-3xl" : "max-w-lg"))}>
            <div className="flex items-center justify-between border-b px-5 py-4">
              <h2 className="font-serif text-xl font-semibold">{title}</h2>
              <button onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-ink-500 hover:bg-cream-200"><X className="size-5" /></button>
            </div>
            <div className="overflow-y-auto p-5">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

// ── Form controls ───────────────────────────────────────────────────────────
export function Field({ label, hint, error, children, className }: { label: string; hint?: string; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 block text-sm font-semibold text-ink-700">{label}</span>
      {children}
      {error ? <span role="alert" className="mt-1.5 block text-[13px] font-medium text-destructive">{error}</span> : hint ? <span className="mt-1.5 block text-[13px] text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

const control = "w-full rounded-lg border border-input bg-card px-3.5 text-[15px] text-foreground placeholder:text-ink-300 transition-shadow focus-visible:border-cherry-400 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cherry-100";
export const Textarea = (p: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cn(control, "min-h-20 py-2.5", p.className)} />;
export const Select = (p: React.SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cn(control, "h-11", p.className)} />;
export const inputCls = cn(control, "h-11");

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50", checked ? "bg-cherry-600" : "bg-cream-400")}>
      <motion.span layout transition={{ type: "spring", stiffness: 600, damping: 32 }} className={cn("absolute top-0.5 size-5 rounded-full bg-white shadow", checked ? "right-0.5" : "left-0.5")} />
    </button>
  );
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="inline-flex rounded-lg border bg-cream-200 p-0.5" role="radiogroup">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={cn("rounded-md px-3 py-1.5 text-sm font-semibold transition-colors", value === o.value ? "bg-card text-cherry-700 shadow-sm" : "text-ink-500 hover:text-ink-900")}>{o.label}</button>
      ))}
    </div>
  );
}

/** Pick an image, upload it right away, and hand the storage key back. */
export function ImageUpload({ kind, value, onChange, label, className, rounded }: { kind: "logo" | "cover" | "item" | "gallery"; value: string | null; onChange: (key: string | null) => void; label: string; className?: string; rounded?: boolean }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={className}>
      <button type="button" onClick={() => input.current?.click()} aria-label={label}
        className={cn("group relative flex size-full min-h-28 items-center justify-center overflow-hidden border-2 border-dashed border-cream-400 bg-cream-100 text-ink-400 transition-colors hover:border-cherry-400 hover:bg-cherry-50", rounded ? "rounded-full" : "rounded-xl")}>
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl(value)!} alt="" className="absolute inset-0 size-full object-cover" />
        ) : (
          <span className="flex flex-col items-center gap-1 px-2 text-center text-xs font-semibold">{busy ? <Loader2 className="size-5 animate-spin" /> : <ImagePlus className="size-5" />}{label}</span>
        )}
        {value && <span className="absolute inset-x-0 bottom-0 bg-ink-900/60 py-1 text-center text-[11px] font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100">Change</span>}
        {busy && value && <span className="absolute inset-0 flex items-center justify-center bg-white/60"><Loader2 className="size-5 animate-spin" /></span>}
      </button>
      {value && <button type="button" onClick={() => onChange(null)} className="mt-1 text-xs font-semibold text-muted-foreground hover:text-destructive">Remove</button>}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = "";
        if (!f) return;
        setBusy(true);
        try { onChange(await uploadImage(kind, f)); } catch (err) { toast("err", (err as Error).message); } finally { setBusy(false); }
      }} />
    </div>
  );
}

export function Empty({ icon, title, sub, action }: { icon: ReactNode; title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border-2 border-dashed border-cream-300 bg-card/60 px-6 py-14 text-center">
      <div className="mb-3 flex size-14 items-center justify-center rounded-full bg-cherry-50 text-cherry-600">{icon}</div>
      <p className="font-serif text-xl font-semibold">{title}</p>
      {sub && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{sub}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-serif text-3xl font-semibold sm:text-4xl">{title}</h1>
        {sub && <p className="mt-1 text-muted-foreground">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
