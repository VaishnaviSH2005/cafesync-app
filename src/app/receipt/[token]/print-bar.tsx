"use client";

import { Printer, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatINR } from "@/lib/money";

export function PrintBar({ billNo, cafe, totalPaise }: { billNo: number; cafe: string; totalPaise: number }) {
  const share = () => {
    const text = `${cafe} — bill #${billNo}, ${formatINR(totalPaise)}\n${location.href.split("?")[0]}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  };
  return (
    <>
      <Button size="sm" onClick={() => window.print()}><Printer /> Print / Save PDF</Button>
      <Button size="sm" variant="outline" onClick={share}><Share2 /> Share on WhatsApp</Button>
    </>
  );
}
