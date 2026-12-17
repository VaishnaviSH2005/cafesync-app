import type { CafeStatus } from "@/generated/prisma/enums";
import { cn } from "@/lib/utils";

const styles: Record<CafeStatus, string> = {
  DRAFT: "bg-cream-200 text-ink-500",
  PENDING: "bg-amber-100 text-amber-900",
  APPROVED: "bg-green-100 text-green-900",
  REJECTED: "bg-cherry-100 text-cherry-800",
  SUSPENDED: "bg-ink-900 text-cream-100",
};

export function StatusBadge({ status, className }: { status: CafeStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold tracking-wide uppercase", styles[status], className)}>
      <span className="size-1.5 rounded-full bg-current opacity-70" />
      {status.toLowerCase()}
    </span>
  );
}
