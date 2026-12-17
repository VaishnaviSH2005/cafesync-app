"use client";

import { Check, Minus, Plus } from "lucide-react";
import { useState } from "react";
import { addLine, lineKey, priceSelection, type CartLine } from "@/components/ordering/cart";
import type { PublicMenuItem } from "@/components/menu-view";
import { useGuest, useT } from "@/components/guest";
import { Button } from "@/components/ui/button";
import { inputCls, Modal } from "@/components/ui/kit";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";

/** Choose a size and add-ons, set a quantity and a note, then add to the order. */
export function ItemCustomizer({ item, onClose, onAdd }: { item: PublicMenuItem | null; onClose: () => void; onAdd: (line: CartLine) => void }) {
  const kn = useGuest()?.lang === "kn";
  return (
    <Modal open={!!item} onClose={onClose} title={(kn && item?.nameKn) || item?.name || "Add item"}>
      {/* key resets the form for every item */}
      {item && <Form key={item.id} item={item} onAdd={(l) => { onAdd(l); onClose(); }} />}
    </Modal>
  );
}

function Form({ item, onAdd }: { item: PublicMenuItem; onAdd: (line: CartLine) => void }) {
  const [variantId, setVariantId] = useState<string | undefined>(item.variants.find((v) => v.isDefault)?.id ?? item.variants[0]?.id);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  const price = priceSelection(item, variantId, chosen, qty);
  const t = useT();
  const kn = useGuest()?.lang === "kn";
  const pick = (en: string, local: string | null) => (kn && local ? local : en);

  const toggle = (groupId: string, optId: string) => {
    const g = item.groups.find((x) => x.id === groupId)!;
    const next = new Set(chosen);
    if (next.has(optId)) next.delete(optId);
    else if (g.maxSelect === 1) { for (const o of g.options) next.delete(o.id); next.add(optId); }
    else if (g.options.filter((o) => next.has(o.id)).length < g.maxSelect) next.add(optId);
    setChosen(next);
  };

  const add = () => {
    const ids = price.opts.map((o) => o.id);
    onAdd({
      key: lineKey(item.id, price.variant?.id, ids, note.trim() || undefined), itemId: item.id, name: item.name,
      variantId: price.variant?.id, variantName: price.variant?.name, modifierIds: ids, modifierNames: price.opts.map((o) => o.name),
      unitPaise: price.unitPaise, qty, note: note.trim() || undefined,
    });
  };

  return (
    <div className="space-y-5">
      {item.description && <p className="text-sm text-muted-foreground">{item.description}</p>}

      {item.variants.length > 0 && (
        <fieldset>
          <legend className="mb-2 text-sm font-bold">{t("Size")}</legend>
          <div className="space-y-2">
            {item.variants.map((v) => (
              <label key={v.id} className={cn("flex cursor-pointer items-center justify-between rounded-xl border-2 px-4 py-3 font-semibold", variantId === v.id ? "border-cherry-600 bg-cherry-50" : "hover:bg-cream-100")}>
                <span className="flex items-center gap-3"><input type="radio" name="size" checked={variantId === v.id} onChange={() => setVariantId(v.id)} className="size-4 accent-cherry-600" />{pick(v.name, v.nameKn)}</span>
                <span>{formatINR(v.pricePaise)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {item.groups.map((g) => {
        const n = g.options.filter((o) => chosen.has(o.id)).length;
        return (
          <fieldset key={g.id}>
            <legend className="mb-2 flex w-full items-baseline justify-between text-sm font-bold">
              <span>{pick(g.name, g.nameKn)}</span>
              <span className="text-xs font-semibold text-muted-foreground">{t(g.minSelect > 0 ? "Required" : "Optional")} · {g.maxSelect === 1 ? t("choose 1") : t("up to {n}", { n: g.maxSelect })}</span>
            </legend>
            <div className="space-y-2">
              {g.options.map((o) => {
                const on = chosen.has(o.id);
                const full = !on && g.maxSelect > 1 && n >= g.maxSelect;
                return (
                  <label key={o.id} className={cn("flex items-center justify-between rounded-xl border-2 px-4 py-3 font-semibold", on ? "border-cherry-600 bg-cherry-50" : "hover:bg-cream-100", full ? "cursor-not-allowed opacity-50" : "cursor-pointer")}>
                    <span className="flex items-center gap-3">
                      <input type={g.maxSelect === 1 ? "radio" : "checkbox"} name={g.id} checked={on} disabled={full} onChange={() => toggle(g.id, o.id)} className="size-4 accent-cherry-600" />{pick(o.name, o.nameKn)}
                    </span>
                    <span className="text-sm text-muted-foreground">{o.pricePaise ? `+${formatINR(o.pricePaise)}` : t("Free")}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        );
      })}

      <label className="block">
        <span className="mb-1.5 block text-sm font-bold">{t("Any request? (optional)")}</span>
        <input className={inputCls} value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder={t("Less spicy, no onions…")} />
      </label>

      <div className="flex items-center gap-4 border-t pt-4">
        <div className="inline-flex h-12 items-center rounded-xl border-2">
          <button type="button" aria-label="Less" className="px-3.5 hover:bg-cream-200" onClick={() => setQty((q) => Math.max(1, q - 1))}><Minus className="size-4" /></button>
          <span className="w-8 text-center text-lg font-bold" aria-live="polite">{qty}</span>
          <button type="button" aria-label="More" className="px-3.5 hover:bg-cream-200" onClick={() => setQty((q) => Math.min(20, q + 1))}><Plus className="size-4" /></button>
        </div>
        <Button size="lg" className="flex-1" onClick={add} disabled={!!price.problem}><Check /> {t("Add")} · {formatINR(price.totalPaise)}</Button>
      </div>
      {price.problem && <p role="alert" className="-mt-2 text-center text-sm font-medium text-cherry-700">{price.problem}</p>}
    </div>
  );
}

export { addLine };
