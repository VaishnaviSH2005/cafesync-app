"use client";

import { Loader2, type LucideIcon } from "lucide-react";
import { useLinkStatus } from "next/link";
import { cn } from "@/lib/utils";

/** A menu icon that turns into a spinner while its page is still loading. Use inside a <Link>. */
export function LinkIcon({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  const { pending } = useLinkStatus();
  return pending ? <Loader2 aria-hidden className={cn(className, "animate-spin")} /> : <Icon aria-hidden className={className} />;
}
