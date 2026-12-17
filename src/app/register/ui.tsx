"use client";

import { Check, FileText, ImageIcon, Loader2, UploadCloud, X } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Field({
  label, hint, error, htmlFor, children, className,
}: { label: string; hint?: string; error?: string; htmlFor?: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-semibold text-ink-700">{label}</label>
      {children}
      {error ? (
        <p role="alert" className="mt-1.5 text-[13px] font-medium text-destructive">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-[13px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function Chip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold transition-colors",
        selected ? "border-cherry-600 bg-cherry-600 text-primary-foreground" : "border-input bg-card text-ink-700 hover:bg-cream-200",
      )}
    >
      {selected && <Check className="size-3.5" />}
      {children}
    </button>
  );
}

export function SectionTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="mb-6">
      <h2 className="font-serif text-2xl font-semibold text-ink-900 sm:text-3xl">{title}</h2>
      {sub && <p className="mt-1.5 text-[15px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

export function Stepper({ steps, current, onJump }: { steps: readonly string[]; current: number; onJump: (i: number) => void }) {
  return (
    <ol className="flex items-center gap-2" aria-label="Registration progress">
      {steps.map((title, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={title} className="flex flex-1 items-center gap-2 last:flex-none">
            <button
              type="button"
              disabled={!done}
              onClick={() => onJump(i)}
              aria-current={active ? "step" : undefined}
              className={cn("flex items-center gap-2.5 rounded-lg py-1 text-left", done && "cursor-pointer")}
            >
              <span
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-full text-[13px] font-bold transition-colors",
                  done && "bg-cherry-600 text-primary-foreground",
                  active && "bg-cherry-100 text-cherry-800 ring-2 ring-cherry-600",
                  !done && !active && "bg-cream-200 text-ink-400",
                )}
              >
                {done ? <Check className="size-4" /> : i + 1}
              </span>
              <span className={cn("hidden text-sm font-semibold sm:inline", active ? "text-ink-900" : "text-ink-400")}>{title}</span>
            </button>
            {i < steps.length - 1 && <span className={cn("h-0.5 flex-1 rounded-full", done ? "bg-cherry-600" : "bg-cream-300")} />}
          </li>
        );
      })}
    </ol>
  );
}

export interface UploadedFile {
  key: string;
  fileName: string;
}

/** Click-or-drop uploader that posts to the registration upload endpoint. */
export function FileDrop({
  kind, accept, label, hint, file, onChange, error,
}: {
  kind: "logo" | "cover" | "document";
  accept: string;
  label: string;
  hint: string;
  file?: UploadedFile;
  onChange: (f: UploadedFile | undefined) => void;
  error?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [over, setOver] = useState(false);
  const isImage = kind !== "document";

  async function upload(f: File) {
    setBusy(true);
    setProblem(undefined);
    try {
      const body = new FormData();
      body.set("kind", kind);
      body.set("file", f);
      const res = await fetch("/api/public/register/upload", { method: "POST", body });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Upload failed");
      onChange({ key: json.key, fileName: json.fileName });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const shown = problem ?? error;
  const preview = isImage && file ? `/api/files/public/${encodeURIComponent(file.key.replace("public/", ""))}` : null;

  return (
    <Field label={label} hint={hint} error={shown}>
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) void upload(f); }}
        className={cn(
          "flex items-center gap-4 rounded-xl border-2 border-dashed bg-card p-4 transition-colors",
          over ? "border-cherry-500 bg-cherry-50" : shown ? "border-destructive/60" : "border-input",
        )}
      >
        <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-cream-200 text-ink-400">
          {busy ? <Loader2 className="size-5 animate-spin" /> : preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="" className="size-full object-cover" />
          ) : file ? <FileText className="size-6 text-cherry-600" /> : isImage ? <ImageIcon className="size-6" /> : <UploadCloud className="size-6" />}
        </div>
        <div className="min-w-0 flex-1">
          {file ? (
            <p className="truncate text-sm font-semibold text-ink-900">{file.fileName}</p>
          ) : (
            <p className="text-sm text-muted-foreground">Drag a file here, or</p>
          )}
          <div className="mt-1 flex gap-3 text-sm font-semibold">
            <button type="button" onClick={() => input.current?.click()} disabled={busy} className="text-primary underline-offset-4 hover:underline">
              {file ? "Replace" : "Choose file"}
            </button>
            {file && (
              <button type="button" onClick={() => onChange(undefined)} className="inline-flex items-center gap-1 text-ink-500 hover:text-destructive">
                <X className="size-3.5" /> Remove
              </button>
            )}
          </div>
        </div>
        <input ref={input} type="file" accept={accept} className="sr-only" aria-label={label}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
      </div>
    </Field>
  );
}
