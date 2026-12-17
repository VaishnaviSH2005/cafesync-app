import { cn } from "@/lib/utils";

/** CafeOS wordmark: a steaming-cup mark in cherry with a serif wordmark. */
export function Brand({ className, light = false }: { className?: string; light?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <svg width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden>
        <rect width="32" height="32" rx="9" fill={light ? "#FBF5EA" : "#9B1B30"} />
        <path d="M9 14h12v5a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5v-5Z" fill={light ? "#9B1B30" : "#FBF5EA"} />
        <path d="M21 15.5h1.5a2.5 2.5 0 0 1 0 5H21" stroke={light ? "#9B1B30" : "#FBF5EA"} strokeWidth="1.8" />
        <path d="M13 8c-.8 1 .8 1.6 0 2.8M17 8c-.8 1 .8 1.6 0 2.8" stroke={light ? "#9B1B30" : "#FBF5EA"} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      <span className={cn("font-serif text-[22px] font-semibold tracking-tight", light ? "text-[#fbf5ea]" : "text-ink-900")}>
        Cafe<span className={light ? "text-[#e8b4bc]" : "text-primary"}>OS</span>
      </span>
    </span>
  );
}
