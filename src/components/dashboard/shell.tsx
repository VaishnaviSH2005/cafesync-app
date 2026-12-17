"use client";

import { PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { CommandPalette } from "./command-palette";
import { DashboardNav, type NavItem } from "./nav";

/** Sidebar + content. The sidebar folds to icons (more room on a counter tablet); Ctrl+K jumps anywhere. */
export function DashboardShell({ items, cafeName, children }: { items: NavItem[]; cafeName?: string; children: ReactNode }) {
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [palette, setPalette] = useState(false);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setCollapsed(localStorage.getItem("cafeos-sidebar") === "collapsed"); }, []);
  const toggle = () => setCollapsed((c) => { localStorage.setItem("cafeos-sidebar", c ? "open" : "collapsed"); return !c; });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); return; }
      const typing = (e.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable]");
      if (typing || e.ctrlKey || e.metaKey) return;
      if (e.key === "[") toggle();
      // Alt+1…9 opens the nth section.
      const n = e.altKey && /^Digit[1-9]$/.test(e.code) ? Number(e.code.slice(5)) : 0;
      if (n && items[n - 1]) { e.preventDefault(); router.push(items[n - 1].href); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [items, router]);

  return (
    <div className={cn("mx-auto grid max-w-[1400px] gap-6 px-4 py-6 sm:px-6 lg:gap-8 lg:py-8", collapsed ? "lg:grid-cols-[56px_1fr]" : "lg:grid-cols-[230px_1fr]")}>
      <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start print:hidden">
        {cafeName && !collapsed && <p className="mb-3 hidden truncate px-3 font-serif text-lg font-semibold lg:block">{cafeName}</p>}
        <button onClick={() => setPalette(true)} className={cn("mb-3 hidden h-10 w-full items-center gap-2 rounded-lg border bg-card text-sm text-muted-foreground hover:bg-cream-200 lg:flex", collapsed ? "justify-center" : "px-3")} aria-label="Search and jump (Ctrl+K)">
          <Search className="size-4" />{!collapsed && <><span>Jump to…</span><kbd className="ml-auto rounded border bg-cream-100 px-1.5 text-[11px] font-semibold">Ctrl K</kbd></>}
        </button>
        <DashboardNav items={items} collapsed={collapsed} />
        <button onClick={toggle} className="mt-3 hidden w-full items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold text-muted-foreground hover:bg-cream-200 lg:flex" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-pressed={collapsed}>
          {collapsed ? <PanelLeftOpen className="size-4" /> : <><PanelLeftClose className="size-4" /> Collapse</>}
        </button>
      </aside>
      <main className="min-w-0">{children}</main>
      {palette && <CommandPalette items={items} onClose={() => setPalette(false)} />}
    </div>
  );
}
