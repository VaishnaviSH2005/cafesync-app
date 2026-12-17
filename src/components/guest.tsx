"use client";

import { Moon, Sun } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { brandColor } from "@/lib/color";
import { translate, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface Guest { lang: Lang; setLang: (l: Lang) => void; dark: boolean; toggleDark: () => void }
const Ctx = createContext<Guest | null>(null);

/** Null outside customer pages (staff screens stay English and light). */
export const useGuest = () => useContext(Ctx);

export function useT() {
  const lang = useContext(Ctx)?.lang ?? "en";
  return useCallback((text: string, vars?: Record<string, string | number>) => translate(lang, text, vars), [lang]);
}

/** Wraps customer pages: the café's accent colour, language and light/dark choice. */
export function GuestShell({ accent, children, className }: { accent?: string | null; children: ReactNode; className?: string }) {
  const [lang, setLangState] = useState<Lang>("en");
  const [dark, setDark] = useState(false);

  // Read the saved choice after mount so server and client markup match.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    try {
      if (localStorage.getItem("cafeos-lang") === "kn") setLangState("kn");
      const theme = localStorage.getItem("cafeos-theme");
      setDark(theme ? theme === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches);
    } catch { /* storage blocked */ }
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const remember = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };
  const setLang = (l: Lang) => { setLangState(l); remember("cafeos-lang", l); };
  const toggleDark = () => setDark((d) => { remember("cafeos-theme", d ? "light" : "dark"); return !d; });

  return (
    <Ctx.Provider value={{ lang, setLang, dark, toggleDark }}>
      <div lang={lang} className={cn("guest flex-1", dark && "dark", className)} style={{ "--brand": brandColor(accent) } as CSSProperties}>{children}</div>
    </Ctx.Provider>
  );
}

/** Language and theme switch, designed to sit on a coloured header. */
export function GuestControls({ className }: { className?: string }) {
  const g = useGuest();
  if (!g) return null;
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="inline-flex rounded-full bg-black/25 p-0.5 text-sm font-semibold backdrop-blur" role="radiogroup" aria-label="Language">
        {([["en", "EN"], ["kn", "ಕನ್ನಡ"]] as const).map(([k, label]) => (
          <button key={k} role="radio" aria-checked={g.lang === k} onClick={() => g.setLang(k)} className={cn("rounded-full px-3 py-1", g.lang === k ? "bg-white text-neutral-900" : "text-white")}>{label}</button>
        ))}
      </div>
      <button onClick={g.toggleDark} aria-label={g.dark ? "Use light theme" : "Use dark theme"} aria-pressed={g.dark} className="flex size-8 items-center justify-center rounded-full bg-black/25 text-white backdrop-blur">
        {g.dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
      </button>
    </div>
  );
}
