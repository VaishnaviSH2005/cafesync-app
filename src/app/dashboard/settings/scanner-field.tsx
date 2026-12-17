"use client";

import { Loader2, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { useToast } from "@/components/ui/kit";
import { api, imageUrl } from "@/lib/api-client";
import { upiIdFromQr } from "@/lib/upi";
import { cn } from "@/lib/utils";

/** The text inside a QR picture, or null when none can be read. Runs in the browser. */
async function readQr(file: File): Promise<string | null> {
  const [{ default: jsQR }, bitmap] = await Promise.all([import("jsqr"), createImageBitmap(file)]);
  // Photos of a counter stand often read better at one size than another.
  for (const size of [1200, 800, 500]) {
    const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff"; // transparent screenshots would otherwise read as black
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
    const found = jsQR(data, width, height);
    if (found) return found.data;
  }
  return null;
}

/** Upload the café's own payment scanner (GPay, PhonePe, Paytm or bank QR). */
export function ScannerField({ value, disabled, onChange }: { value: string; disabled: boolean; onChange: (key: string, upiId?: string) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setNote("");
    try {
      const body = new FormData();
      body.set("kind", "upiqr");
      body.set("file", file);
      const { key } = await api<{ key: string }>("/api/v1/uploads", { body });
      const text = await readQr(file).catch(() => null);
      const upiId = text ? upiIdFromQr(text) : null;
      onChange(key, upiId ?? undefined);
      setNote(upiId ? `Read the UPI ID ${upiId} from your scanner. Check it is yours, then press Save.`
        : text ? "Picture added. We couldn't find a UPI ID in it, so type it above, then press Save."
        : "Picture added, but we couldn't read a QR code in it. Check it is your scanner (a straight, clear picture works best), then press Save.");
    } catch (e) { toast("err", (e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold text-ink-700">Your payment scanner</p>
      <div className="flex flex-wrap items-center gap-3">
        {value && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl(value)!} alt="Your payment scanner" className="size-28 rounded-lg border bg-white object-contain p-1" />
        )}
        {!disabled && (
          <>
            <label className={cn(buttonVariants({ variant: "outline" }), "cursor-pointer")}>
              {busy ? <Loader2 className="animate-spin" /> : <Upload />} {value ? "Replace" : "Upload scanner"}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy} onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            {value && <Button type="button" variant="ghost" onClick={() => { onChange(""); setNote("Scanner removed. Press Save."); }}><Trash2 /> Remove</Button>}
          </>
        )}
      </div>
      <p className="mt-1.5 text-[13px] text-muted-foreground">{disabled ? "Only the owner can change this." : "A screenshot or photo of your GPay, PhonePe, Paytm or bank QR. Guests see it on their bill."}</p>
      {note && <p role="status" className="mt-2 text-sm font-medium text-cherry-800">{note}</p>}
    </div>
  );
}
