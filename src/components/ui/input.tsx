import * as React from "react";
import { cn } from "@/lib/utils";

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "h-11 w-full rounded-lg border border-input bg-card px-3.5 text-[15px] text-foreground placeholder:text-ink-300",
        "transition-shadow focus-visible:border-cherry-400 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cherry-100",
        "aria-[invalid=true]:border-destructive",
        className,
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("mb-1.5 block text-sm font-semibold text-ink-700", className)} {...props} />;
}
