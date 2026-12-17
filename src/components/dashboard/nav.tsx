"use client";

import { motion } from "framer-motion";
import { CalendarCheck, ChefHat, LayoutDashboard, Lock, Receipt, Settings2, ShoppingBag, Store, Table2, Users, UtensilsCrossed, BarChart3, CircleUserRound, Star } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LinkIcon } from "@/components/link-icon";
import { cn } from "@/lib/utils";

const ICONS = { overview: LayoutDashboard, menu: UtensilsCrossed, tables: Table2, reservations: CalendarCheck, profile: Store, orders: ShoppingBag, kitchen: ChefHat, billing: Receipt, reports: BarChart3, staff: Users, settings: Settings2, guests: Star, account: CircleUserRound } as const;
export type NavIcon = keyof typeof ICONS;
export interface NavItem { href: string; label: string; icon: NavIcon; badge?: number; soon?: string }

export function DashboardNav({ items, collapsed }: { items: NavItem[]; collapsed?: boolean }) {
  const path = usePathname();
  const active = (href: string) => (href === "/dashboard" ? path === href : path === href || path.startsWith(`${href}/`));
  return (
    <nav aria-label="Dashboard" className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
      {items.map((it) => {
        const Icon = ICONS[it.icon];
        const on = !it.soon && active(it.href);
        const body = (
          <>
            {on && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-lg bg-cherry-600 shadow-sm" transition={{ type: "spring", stiffness: 500, damping: 40 }} />}
            <LinkIcon icon={Icon} className="relative size-[18px] shrink-0" />
            <span className={cn("relative whitespace-nowrap", collapsed && "lg:sr-only")}>{it.label}</span>
            {it.badge ? <span className={cn("relative ml-auto rounded-full px-1.5 text-[11px] font-bold", collapsed && "lg:absolute lg:-top-1 lg:right-0", on ? "bg-white/25 text-white" : "bg-cherry-600 text-white")}>{it.badge}</span> : null}
            {it.soon && <span className="relative ml-auto inline-flex items-center gap-1 rounded-full bg-cream-200 px-2 py-0.5 text-[10px] font-bold tracking-wide text-ink-400 uppercase"><Lock className="size-2.5" />{it.soon}</span>}
          </>
        );
        const cls = cn("relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors",
          on ? "text-white" : it.soon ? "cursor-not-allowed text-ink-300" : "text-ink-700 hover:bg-cream-200");
        return it.soon
          ? <span key={it.label} className={cls} aria-disabled title={`Coming in ${it.soon}`}>{body}</span>
          : <Link key={it.href} href={it.href} className={cls} aria-current={on ? "page" : undefined} title={collapsed ? it.label : undefined}>{body}</Link>;
      })}
    </nav>
  );
}
