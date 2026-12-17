"use client";

import { CornerDownLeft, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { NavItem } from "./nav";

/** Things people look for, beyond the section names. Shown only if the section is allowed. */
const ACTIONS: { label: string; href: string; needs: string; words: string }[] = [
  { label: "Take a new order", href: "/dashboard/orders", needs: "/dashboard/orders", words: "add waiter table" },
  { label: "Print table QR codes", href: "/dashboard/tables/qr", needs: "/dashboard/tables", words: "qr cards pdf" },
  { label: "Mark a dish sold out", href: "/dashboard/menu", needs: "/dashboard/menu", words: "availability stock" },
  { label: "Today's report", href: "/dashboard/reports", needs: "/dashboard/reports", words: "sales gst excel" },
  { label: "Add a staff member", href: "/dashboard/staff", needs: "/dashboard/staff", words: "invite cashier waiter" },
  { label: "Coupons, printers and happy hour", href: "/dashboard/settings", needs: "/dashboard/settings", words: "discount thermal upi razorpay colour" },
  { label: "Change my password", href: "/dashboard/account", needs: "/dashboard/account", words: "security" },
];

export function CommandPalette({ items, onClose }: { items: NavItem[]; onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const allowed = new Set(items.map((i) => i.href));
  const all = [
    ...items.map((i) => ({ label: i.label, href: i.href, words: "" })),
    ...ACTIONS.filter((a) => allowed.has(a.needs)),
  ];
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = all.filter((x) => words.every((w) => `${x.label} ${x.words}`.toLowerCase().includes(w)));
  const go = (href: string) => { onClose(); router.push(href); };

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-ink-900/50 p-4 pt-[12vh]" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Jump to" className="w-full max-w-lg overflow-hidden rounded-2xl bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b px-4">
          <Search className="size-4 text-muted-foreground" />
          <input autoFocus value={q} placeholder="Where to? Try “sold out” or “GST”" aria-label="Search"
            className="h-14 w-full bg-transparent outline-none"
            onChange={(e) => { setQ(e.target.value); setAt(0); }}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") { e.preventDefault(); setAt((n) => Math.min(found.length - 1, n + 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setAt((n) => Math.max(0, n - 1)); }
              if (e.key === "Enter" && found[at]) go(found[at].href);
            }} />
        </div>
        <ul role="listbox" className="max-h-80 overflow-y-auto p-2">
          {found.map((x, i) => (
            <li key={`${x.label}${x.href}`} role="option" aria-selected={i === at}>
              <button onMouseEnter={() => setAt(i)} onClick={() => go(x.href)} className={cn("flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-semibold", i === at && "bg-cherry-600 text-white")}>
                {x.label}{i === at && <CornerDownLeft className="size-4" />}
              </button>
            </li>
          ))}
          {!found.length && <li className="px-3 py-6 text-center text-sm text-muted-foreground">Nothing found.</li>}
        </ul>
        <p className="border-t px-4 py-2 text-[11px] text-muted-foreground">↑↓ to move · Enter to open · Alt+1–9 opens a section · [ folds the sidebar</p>
      </div>
    </div>
  );
}
