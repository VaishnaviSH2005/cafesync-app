"use client";

import { cn } from "@/lib/utils";

export interface Message { id: string; body: string; fromAdmin: boolean; at: string }

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export const STATUS_STYLE: Record<string, string> = {
  OPEN: "bg-amber-100 text-amber-900", PENDING: "bg-cherry-100 text-cherry-800", RESOLVED: "bg-green-100 text-green-800", CLOSED: "bg-cream-300 text-ink-500",
};

/** A support conversation. `mine` says which side's bubbles sit on the right. */
export function TicketThread({ messages, mine }: { messages: Message[]; mine: "cafe" | "admin" }) {
  return (
    <ul className="space-y-2">
      {messages.map((m) => {
        const own = mine === "admin" ? m.fromAdmin : !m.fromAdmin;
        return (
          <li key={m.id} className={cn("max-w-[85%] rounded-2xl px-4 py-2.5 text-sm", own ? "ml-auto bg-cherry-50" : "bg-cream-100")}>
            <p className="whitespace-pre-wrap">{m.body}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">{m.fromAdmin ? "CafeOS support" : "Café"} · {when(m.at)}</p>
          </li>
        );
      })}
    </ul>
  );
}
