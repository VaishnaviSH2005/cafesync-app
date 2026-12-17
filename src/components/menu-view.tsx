"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Flame, Leaf, Plus, Search, Sparkles, Star, UtensilsCrossed } from "lucide-react";
import { useMemo, useState } from "react";
import { useGuest } from "@/components/guest";
import { translate } from "@/lib/i18n";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";

export interface PublicMenuItem {
  id: string; name: string; nameKn: string | null; description: string | null; descriptionKn: string | null; image: string | null;
  diet: "VEG" | "NON_VEG" | "EGG"; pricePaise: number; tags: string[]; isAvailable: boolean; prepMinutes: number; offPercent?: number;
  variants: { id: string; name: string; nameKn: string | null; pricePaise: number; isDefault: boolean }[];
  groups: { id: string; name: string; nameKn: string | null; minSelect: number; maxSelect: number; options: { id: string; name: string; nameKn: string | null; pricePaise: number }[] }[];
}
export interface PublicMenuCategory { id: string; name: string; nameKn: string | null; items: PublicMenuItem[] }

const DIET_CLS = { VEG: "border-green-600 [&>span]:bg-green-600", NON_VEG: "border-red-700 [&>span]:bg-red-700", EGG: "border-amber-500 [&>span]:bg-amber-500" } as const;
const TAG: Record<string, { label: string; icon: typeof Star }> = {
  bestseller: { label: "Bestseller", icon: Star }, spicy: { label: "Spicy", icon: Flame }, new: { label: "New", icon: Sparkles },
  chef_special: { label: "Chef's special", icon: Sparkles }, jain: { label: "Jain", icon: Leaf }, healthy: { label: "Healthy", icon: Leaf },
};

/** `compact` = one column, for narrow containers such as dialogs. */
export function MenuView({ menu, onAdd, inCart, compact }: { menu: PublicMenuCategory[]; onAdd?: (item: PublicMenuItem) => void; inCart?: Record<string, number>; compact?: boolean }) {
  const guest = useGuest();
  const [localLang, setLang] = useState<"en" | "kn">("en");
  const lang = guest?.lang ?? localLang;
  const w = (text: string, vars?: Record<string, string | number>) => translate(lang, text, vars);
  const [q, setQ] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [active, setActive] = useState<string>("all");
  const hasKn = menu.some((c) => c.nameKn || c.items.some((i) => i.nameKn));
  const t = (en: string, kn: string | null) => (lang === "kn" && kn ? kn : en);

  const shown = useMemo(() => menu
    .filter((c) => active === "all" || c.id === active)
    .map((c) => ({ ...c, items: c.items.filter((i) => (!vegOnly || i.diet === "VEG") && (!q || `${i.name} ${i.nameKn ?? ""} ${i.description ?? ""}`.toLowerCase().includes(q.toLowerCase()))) }))
    .filter((c) => c.items.length), [menu, q, vegOnly, active]);

  if (menu.length === 0) return <p className="rounded-xl border border-dashed py-12 text-center text-muted-foreground">{w("The menu is being prepared. Check back soon!")}</p>;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-44 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-300" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={w("Search the menu…")} aria-label="Search the menu"
            className="h-10 w-full rounded-full border border-input bg-card pr-4 pl-9 text-sm outline-none focus:border-cherry-400 focus:ring-4 focus:ring-cherry-100" />
        </div>
        <button onClick={() => setVegOnly((v) => !v)} aria-pressed={vegOnly}
          className={cn("inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-semibold", vegOnly ? "border-green-600 bg-green-50 text-green-800" : "bg-card hover:bg-cream-200")}>
          <span className="inline-flex size-4 items-center justify-center rounded-[3px] border-[1.5px] border-green-600"><span className="size-2 rounded-full bg-green-600" /></span> {w("Veg only")}
        </button>
        {hasKn && !guest && (
          <div className="inline-flex rounded-full border bg-cream-200 p-0.5 text-sm font-semibold" role="radiogroup" aria-label="Language">
            {([["en", "English"], ["kn", "ಕನ್ನಡ"]] as const).map(([k, l]) => (
              <button key={k} role="radio" aria-checked={lang === k} onClick={() => setLang(k)} className={cn("rounded-full px-3.5 py-1.5", lang === k ? "bg-card text-cherry-700 shadow-sm" : "text-ink-500")}>{l}</button>
            ))}
          </div>
        )}
      </div>

      <div className="no-scrollbar -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1" role="tablist" aria-label="Menu categories">
        {[{ id: "all", name: w("All"), nameKn: null }, ...menu].map((c) => (
          <button key={c.id} role="tab" aria-selected={active === c.id} onClick={() => setActive(c.id)}
            className={cn("shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition-colors", active === c.id ? "border-cherry-600 bg-cherry-600 text-white" : "bg-card hover:bg-cream-200")}>{t(c.name, c.nameKn)}</button>
        ))}
      </div>

      {shown.length === 0 && <p className="py-10 text-center text-muted-foreground">{w("Nothing matches your search.")}</p>}
      <div className="space-y-9">
        {shown.map((c) => (
          <section key={c.id}>
            <h3 className="mb-3 font-serif text-2xl font-semibold">{t(c.name, c.nameKn)}</h3>
            <ul className={cn("grid gap-3", !compact && "md:grid-cols-2")}>
              <AnimatePresence initial={false}>
                {c.items.map((i) => {
                  const price = i.variants.length ? Math.min(...i.variants.map((v) => v.pricePaise)) : i.pricePaise;
                  return (
                    <motion.li key={i.id} layout initial={{ opacity: 0, y: 10 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-40px" }}
                      className={cn("flex gap-4 rounded-2xl border bg-card p-3.5 shadow-card", !i.isAvailable && "opacity-60")}>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start gap-2">
                          <span className={cn("mt-1 inline-flex size-4 shrink-0 items-center justify-center rounded-[3px] border-[1.5px]", DIET_CLS[i.diet])} aria-label={i.diet === "VEG" ? "Vegetarian" : i.diet === "EGG" ? "Contains egg" : "Non-vegetarian"}><span className="size-2 rounded-full" /></span>
                          <h4 className="leading-snug font-semibold">{t(i.name, i.nameKn)}</h4>
                        </div>
                        <p className="mt-1 text-[15px] font-semibold text-cherry-700">{i.variants.length ? w("from {price}", { price: formatINR(price) }) : formatINR(price)}
                          {!!i.offPercent && <span className="ml-2 rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-bold text-green-800">{w("{n}% off", { n: i.offPercent })}</span>}</p>
                        {(i.description || i.descriptionKn) && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{t(i.description ?? "", i.descriptionKn)}</p>}
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {i.tags.map((tag) => { const m = TAG[tag]; if (!m) return null; return <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-gold-50 px-2 py-0.5 text-[11px] font-bold text-gold-600"><m.icon className="size-3" />{w(m.label)}</span>; })}
                          {!i.isAvailable && <span className="rounded-full bg-cream-300 px-2 py-0.5 text-[11px] font-bold text-ink-500">{w("Sold out")}</span>}
                        </div>
                        {i.variants.length > 0 && <p className="mt-1.5 text-xs text-muted-foreground">{i.variants.map((v) => `${t(v.name, v.nameKn)} ${formatINR(v.pricePaise)}`).join(" · ")}</p>}
                      </div>
                      <div className="flex shrink-0 flex-col items-center gap-2">
                        <div className="size-24 overflow-hidden rounded-xl bg-cream-200">
                          {i.image ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={i.image} alt="" loading="lazy" className="size-full object-cover" />
                            : <span className="flex size-full items-center justify-center text-cream-400"><UtensilsCrossed className="size-7" /></span>}
                        </div>
                        {onAdd && (
                          <button type="button" disabled={!i.isAvailable} onClick={() => onAdd(i)} aria-label={`Add ${i.name}`}
                            className="inline-flex h-9 w-24 items-center justify-center gap-1 rounded-lg border-2 border-cherry-600 bg-cherry-50 text-sm font-bold text-cherry-700 transition-colors enabled:hover:bg-cherry-600 enabled:hover:text-white disabled:cursor-not-allowed disabled:border-cream-300 disabled:bg-cream-200 disabled:text-ink-300">
                            {inCart?.[i.id] ? w("{n} added", { n: inCart[i.id] }) : <><Plus className="size-4" /> {w("Add")}</>}
                          </button>
                        )}
                      </div>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
