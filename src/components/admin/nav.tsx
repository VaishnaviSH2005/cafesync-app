"use client";

import { LayoutDashboard, LifeBuoy, Megaphone, ScrollText, Settings2, Store, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LinkIcon } from "@/components/link-icon";
import { cn } from "@/lib/utils";

const items = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/admin/cafes", label: "Cafés", icon: Store },
  { href: "/admin/plans", label: "Plans & billing", icon: Wallet },
  { href: "/admin/support", label: "Support", icon: LifeBuoy },
  { href: "/admin/announcements", label: "Announcements", icon: Megaphone },
  { href: "/admin/audit", label: "Audit log", icon: ScrollText },
  { href: "/admin/settings", label: "Settings", icon: Settings2 },
] as const;

export function AdminNav({ pending }: { pending: number }) {
  const path = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto lg:flex-col" aria-label="Admin">
      {items.map(({ href, label, icon: Icon, ...rest }) => {
        const active = "exact" in rest ? path === href : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={cn("flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors",
              active ? "bg-cherry-600 text-primary-foreground" : "text-ink-700 hover:bg-cream-200")}>
            <LinkIcon icon={Icon} className="size-4.5" />
            <span className="whitespace-nowrap">{label}</span>
            {href === "/admin/cafes" && pending > 0 && (
              <span className={cn("ml-auto rounded-full px-2 py-0.5 text-xs font-bold", active ? "bg-cream-100 text-cherry-700" : "bg-cherry-100 text-cherry-800")}>{pending}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
