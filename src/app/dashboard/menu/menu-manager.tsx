"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowDown, ArrowUp, Copy, FileSpreadsheet, IndianRupee, Layers, Pencil, Plus, Search, Trash2, UtensilsCrossed } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Empty, Field, ImageUpload, inputCls, Modal, PageHeader, Segmented, Select, Switch, Textarea, ToastProvider, useToast } from "@/components/ui/kit";
import { api } from "@/lib/api-client";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { menuTree } from "@/server/owner/menu";
import { ImportExport, PriceChanger, PriceHistory, ScheduleFields, type Schedule } from "./menu-tools";

type Tree = Awaited<ReturnType<typeof menuTree>>;
type Category = Tree["categories"][number];
type Item = Category["items"][number];
type Group = Tree["modifierGroups"][number];

const DIET = {
  VEG: { label: "Veg", cls: "border-green-600", dot: "bg-green-600" },
  NON_VEG: { label: "Non-veg", cls: "border-red-700", dot: "bg-red-700" },
  EGG: { label: "Egg", cls: "border-amber-500", dot: "bg-amber-500" },
} as const;
const TAGS = ["bestseller", "spicy", "new", "chef_special", "jain", "healthy"] as const;
const TAG_LABEL: Record<string, string> = { bestseller: "Bestseller", spicy: "Spicy", new: "New", chef_special: "Chef's special", jain: "Jain", healthy: "Healthy" };
const GST = [0, 500, 1200, 1800, 2800];

const DietMark = ({ diet }: { diet: keyof typeof DIET }) => (
  <span className={cn("inline-flex size-4 shrink-0 items-center justify-center rounded-[3px] border-[1.5px]", DIET[diet].cls)} title={DIET[diet].label}>
    <span className={cn("size-2 rounded-full", DIET[diet].dot)} />
  </span>
);
const rupees = (paise: number) => String(paise / 100);
const toPaise = (v: string) => Math.round(parseFloat(v || "0") * 100);

export function MenuManager(props: { tree: Tree; canManage: boolean }) {
  return (
    <ToastProvider>
      <Inner {...props} />
    </ToastProvider>
  );
}

function Inner({ tree, canManage }: { tree: Tree; canManage: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [diet, setDiet] = useState<"ALL" | keyof typeof DIET>("ALL");
  const [onlyOut, setOnlyOut] = useState(false);
  const [editing, setEditing] = useState<{ item?: Item; categoryId?: string } | null>(null);
  const [catEdit, setCatEdit] = useState<{ cat?: Category } | null>(null);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [tool, setTool] = useState<"import" | "prices" | null>(null);
  const [avail, setAvail] = useState<Record<string, boolean>>({}); // optimistic overrides

  const refresh = () => router.refresh();
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) toast("ok", ok);
      refresh();
      return true;
    } catch (e) {
      toast("err", (e as Error).message);
      return false;
    }
  };
  const isOut = (i: Item) => !(avail[i.id] ?? i.isAvailable) || i.stockCount === 0;

  const toggle = async (i: Item, v: boolean) => {
    setAvail((s) => ({ ...s, [i.id]: v }));
    const ok = await run(() => api(`/api/v1/menu/items/${i.id}`, { method: "PATCH", json: { isAvailable: v } }));
    if (!ok) setAvail((s) => { const n = { ...s }; delete n[i.id]; return n; });
  };

  const filtered = useMemo(
    () =>
      tree.categories.map((c) => ({
        ...c,
        items: c.items.filter(
          (i) =>
            (diet === "ALL" || i.diet === diet) &&
            (!q || `${i.name} ${i.nameKn ?? ""} ${i.description ?? ""}`.toLowerCase().includes(q.toLowerCase())) &&
            (!onlyOut || !(avail[i.id] ?? i.isAvailable) || i.stockCount === 0),
        ),
      })),
    [tree, q, diet, onlyOut, avail],
  );

  const totalItems = tree.categories.reduce((n, c) => n + c.items.length, 0);
  const soldOut = tree.categories.reduce((n, c) => n + c.items.filter(isOut).length, 0);

  const move = (c: Category, dir: -1 | 1) => {
    const ids = tree.categories.map((x) => x.id);
    const i = ids.indexOf(c.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    run(() => api("/api/v1/menu/reorder", { json: { type: "category", ids } }));
  };

  return (
    <div>
      <PageHeader
        title="Menu"
        sub={`${totalItems} item${totalItems === 1 ? "" : "s"} in ${tree.categories.length} categor${tree.categories.length === 1 ? "y" : "ies"}${soldOut ? ` · ${soldOut} sold out` : ""}`}
        actions={
          canManage && (
            <>
              <Button variant="outline" onClick={() => setTool("import")}><FileSpreadsheet /> Import / export</Button>
              <Button variant="outline" disabled={totalItems === 0} onClick={() => setTool("prices")}><IndianRupee /> Change prices</Button>
              <Button variant="outline" onClick={() => setGroupsOpen(true)}><Layers /> Add-ons</Button>
              <Button variant="outline" onClick={() => setCatEdit({})}><Plus /> Category</Button>
              <Button disabled={tree.categories.length === 0} onClick={() => setEditing({})}><Plus /> Add item</Button>
            </>
          )
        }
      />

      {tree.categories.length === 0 ? (
        <Empty
          icon={<UtensilsCrossed className="size-6" />}
          title="Your menu is empty"
          sub="Start with a category like “Tiffin”, “Coffee” or “Meals”, then add dishes to it."
          action={canManage ? <Button onClick={() => setCatEdit({})}><Plus /> Create your first category</Button> : undefined}
        />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <div className="relative min-w-52 flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-300" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search dishes…" className={cn(inputCls, "pl-10")} aria-label="Search dishes" />
            </div>
            <Segmented value={diet} onChange={setDiet} options={[{ value: "ALL", label: "All" }, { value: "VEG", label: "Veg" }, { value: "NON_VEG", label: "Non-veg" }, { value: "EGG", label: "Egg" }]} />
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
              <Switch checked={onlyOut} onChange={setOnlyOut} label="Show only sold-out items" /> Sold out only
            </label>
          </div>

          <div className="space-y-10">
            {filtered.map((c) => (
              <section key={c.id} aria-label={c.name}>
                <div className="mb-3 flex items-center gap-3">
                  <h2 className={cn("font-serif text-2xl font-semibold", !c.isActive && "text-ink-300")}>{c.name}</h2>
                  {c.nameKn && <span className="text-lg text-muted-foreground">{c.nameKn}</span>}
                  {!c.isActive && <span className="rounded-full bg-cream-300 px-2 py-0.5 text-xs font-bold text-ink-500 uppercase">Hidden</span>}
                  <span className="text-sm text-muted-foreground">{c.items.length}</span>
                  {canManage && (
                    <span className="ml-auto flex items-center gap-1">
                      <button aria-label={`Move ${c.name} up`} className="rounded-md p-1.5 text-ink-400 hover:bg-cream-200" onClick={() => move(c, -1)}><ArrowUp className="size-4" /></button>
                      <button aria-label={`Move ${c.name} down`} className="rounded-md p-1.5 text-ink-400 hover:bg-cream-200" onClick={() => move(c, 1)}><ArrowDown className="size-4" /></button>
                      <button aria-label={`Edit ${c.name}`} className="rounded-md p-1.5 text-ink-400 hover:bg-cream-200" onClick={() => setCatEdit({ cat: c })}><Pencil className="size-4" /></button>
                      <button aria-label={`Duplicate ${c.name}`} title="Duplicate category" className="rounded-md p-1.5 text-ink-400 hover:bg-cream-200" onClick={() => run(() => api(`/api/v1/menu/categories/${c.id}/duplicate`, { method: "POST" }), "Copied — it's hidden until you switch it on")}><Copy className="size-4" /></button>
                      <Button size="sm" variant="ghost" onClick={() => setEditing({ categoryId: c.id })}><Plus /> Item</Button>
                    </span>
                  )}
                </div>
                {c.items.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-cream-300 px-4 py-6 text-center text-sm text-muted-foreground">
                    {q || diet !== "ALL" || onlyOut ? "Nothing matches your filters." : "No items yet."}
                  </p>
                ) : (
                  <motion.ul layout className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    <AnimatePresence initial={false}>
                      {c.items.map((i) => {
                        const out = isOut(i);
                        const low = i.stockCount != null && i.lowStockAt != null && i.stockCount > 0 && i.stockCount <= i.lowStockAt;
                        return (
                          <motion.li
                            key={i.id}
                            layout
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.96 }}
                            className={cn("group flex gap-3 rounded-xl border bg-card p-3 shadow-card transition-shadow hover:shadow-md", out && "bg-cream-100")}
                          >
                            <div className={cn("relative size-20 shrink-0 overflow-hidden rounded-lg bg-cream-200", out && "grayscale")}>
                              {i.image ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={i.image} alt="" className="size-full object-cover transition-transform duration-300 group-hover:scale-105" />
                              ) : (
                                <span className="flex size-full items-center justify-center text-cream-400"><UtensilsCrossed className="size-7" /></span>
                              )}
                            </div>
                            <div className="flex min-w-0 flex-1 flex-col">
                              <div className="flex items-start gap-2">
                                <DietMark diet={i.diet} />
                                <p className="min-w-0 flex-1 leading-tight font-semibold">
                                  {i.name}
                                  {i.nameKn && <span className="block text-[13px] font-normal text-muted-foreground">{i.nameKn}</span>}
                                </p>
                              </div>
                              <p className="mt-1 text-sm font-semibold">
                                {i.variants.length ? `from ${formatINR(Math.min(...i.variants.map((v) => v.pricePaise)))}` : formatINR(i.pricePaise)}
                              </p>
                              <div className="mt-1 flex flex-wrap gap-1">
                                {i.tags.slice(0, 3).map((t) => (
                                  <span key={t} className="rounded-full bg-gold-50 px-2 py-0.5 text-[11px] font-bold text-gold-600">{TAG_LABEL[t] ?? t}</span>
                                ))}
                                {low && <span className="rounded-full bg-cherry-50 px-2 py-0.5 text-[11px] font-bold text-cherry-700">Only {i.stockCount} left</span>}
                                {i.stockCount === 0 && <span className="rounded-full bg-cherry-50 px-2 py-0.5 text-[11px] font-bold text-cherry-700">Out of stock</span>}
                              </div>
                              <div className="mt-auto flex items-center gap-2 pt-2">
                                <Switch checked={!out} onChange={(v) => toggle(i, v)} label={`${i.name} available`} disabled={i.stockCount === 0} />
                                <span className="text-xs font-semibold text-muted-foreground">{out ? "Sold out" : "Available"}</span>
                                {canManage && (
                                  <span className="ml-auto flex">
                                    <button className="rounded-md p-1.5 text-ink-400 hover:bg-cream-200 hover:text-primary" aria-label={`Duplicate ${i.name}`} onClick={() => run(() => api(`/api/v1/menu/items/${i.id}/duplicate`, { method: "POST" }), "Copied")}>
                                      <Copy className="size-4" />
                                    </button>
                                    <button className="rounded-md p-1.5 text-ink-400 hover:bg-cream-200 hover:text-primary" aria-label={`Edit ${i.name}`} onClick={() => setEditing({ item: i })}>
                                      <Pencil className="size-4" />
                                    </button>
                                  </span>
                                )}
                              </div>
                            </div>
                          </motion.li>
                        );
                      })}
                    </AnimatePresence>
                  </motion.ul>
                )}
              </section>
            ))}
          </div>
        </>
      )}

      {canManage && (
        <>
          {/* Mounted only while open, so each form starts from the current menu rather than the last entry. */}
          {editing && <ItemEditor key={editing.item?.id ?? `new-${editing.categoryId ?? ""}`} open state={editing} tree={tree} onClose={() => setEditing(null)} onDone={refresh} />}
          {catEdit && <CategoryEditor key={catEdit.cat?.id ?? "new-cat"} open cat={catEdit.cat} onClose={() => setCatEdit(null)} onDone={refresh} />}
          <GroupsManager open={groupsOpen} groups={tree.modifierGroups} onClose={() => setGroupsOpen(false)} onDone={refresh} />
          {tool === "import" && <ImportExport onClose={() => setTool(null)} onDone={refresh} />}
          {tool === "prices" && <PriceChanger categories={tree.categories} onClose={() => setTool(null)} onDone={refresh} />}
        </>
      )}
    </div>
  );
}

// ── Category editor ─────────────────────────────────────────────────────────
function CategoryEditor({ open, cat, onClose, onDone }: { open: boolean; cat?: Category; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(cat?.name ?? "");
  const [nameKn, setNameKn] = useState(cat?.nameKn ?? "");
  const [active, setActive] = useState(cat?.isActive ?? true);
  const [schedule, setSchedule] = useState<Schedule | null>((cat?.schedule as Schedule | null) ?? null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const json = { name, nameKn: nameKn || null, isActive: active, schedule };
      if (cat) await api(`/api/v1/menu/categories/${cat.id}`, { method: "PATCH", json });
      else await api("/api/v1/menu/categories", { json });
      toast("ok", cat ? "Category saved" : "Category created");
      onDone();
      onClose();
    } catch (e) {
      toast("err", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const del = async () => {
    if (!cat || !confirm(`Delete “${cat.name}”?`)) return;
    try {
      await api(`/api/v1/menu/categories/${cat.id}`, { method: "DELETE" });
      toast("ok", "Category deleted");
      onDone();
      onClose();
    } catch (e) {
      toast("err", (e as Error).message);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={cat ? "Edit category" : "New category"}>
      <div className="space-y-4">
        <Field label="Name"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Tiffin" autoFocus /></Field>
        <Field label="Name in Kannada (optional)"><input className={inputCls} value={nameKn} onChange={(e) => setNameKn(e.target.value)} placeholder="ಉಪಾಹಾರ" lang="kn" /></Field>
        <label className="flex items-center justify-between gap-3 rounded-lg bg-cream-100 px-4 py-3 text-sm font-semibold">
          <span>
            Show to customers
            <span className="block text-xs font-normal text-muted-foreground">Hide a category (e.g. breakfast) without deleting it.</span>
          </span>
          <Switch checked={active} onChange={setActive} label="Show category to customers" />
        </label>
        <ScheduleFields value={schedule} onChange={setSchedule} />
        <div className="flex justify-between pt-2">
          {cat ? <Button variant="ghost" className="text-destructive" onClick={del}><Trash2 /> Delete</Button> : <span />}
          <Button onClick={save} disabled={busy || !name.trim()}>{busy ? "Saving…" : "Save"}</Button>
        </div>
      </div>
    </Modal>
  );
}

// ── Item editor ─────────────────────────────────────────────────────────────
interface VariantRow { id?: string; name: string; price: string; isDefault: boolean }

function ItemEditor({ open, state, tree, onClose, onDone }: { open: boolean; state: { item?: Item; categoryId?: string } | null; tree: Tree; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const it = state?.item;
  const [f, setF] = useState(() => ({
    categoryId: it?.categoryId ?? state?.categoryId ?? tree.categories[0]?.id ?? "",
    name: it?.name ?? "",
    nameKn: it?.nameKn ?? "",
    description: it?.description ?? "",
    imageKey: (it?.imageKey ?? null) as string | null,
    diet: (it?.diet ?? "VEG") as keyof typeof DIET,
    price: it ? rupees(it.pricePaise) : "",
    taxBps: it?.taxBps ?? 500,
    prepMinutes: String(it?.prepMinutes ?? 10),
    tags: (it?.tags ?? []) as string[],
    isAvailable: it?.isAvailable ?? true,
    track: it?.stockCount != null,
    stockCount: String(it?.stockCount ?? 20),
    lowStockAt: String(it?.lowStockAt ?? 5),
    modifierGroupIds: (it?.modifierGroupIds ?? []) as string[],
  }));
  const [variants, setVariants] = useState<VariantRow[]>(() => (it?.variants ?? []).map((v) => ({ id: v.id, name: v.name, price: rupees(v.pricePaise), isDefault: v.isDefault })));
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));

  const save = async () => {
    setBusy(true);
    try {
      const vs = variants.filter((v) => v.name.trim());
      const json = {
        categoryId: f.categoryId,
        name: f.name,
        nameKn: f.nameKn || null,
        description: f.description || null,
        imageKey: f.imageKey,
        diet: f.diet,
        pricePaise: vs.length ? toPaise(vs.find((v) => v.isDefault)?.price ?? vs[0].price) : toPaise(f.price),
        taxBps: f.taxBps,
        prepMinutes: Number(f.prepMinutes) || 10,
        tags: f.tags,
        isAvailable: f.isAvailable,
        stockCount: f.track ? Number(f.stockCount) || 0 : null,
        lowStockAt: f.track ? Number(f.lowStockAt) || 0 : null,
        variants: vs.map((v, i) => ({ ...(v.id ? { id: v.id } : {}), name: v.name, pricePaise: toPaise(v.price), isDefault: v.isDefault || (i === 0 && !vs.some((x) => x.isDefault)) })),
        modifierGroupIds: f.modifierGroupIds,
      };
      if (it) await api(`/api/v1/menu/items/${it.id}`, { method: "PATCH", json });
      else await api("/api/v1/menu/items", { json });
      toast("ok", it ? "Item saved" : "Item added");
      onDone();
      onClose();
    } catch (e) {
      toast("err", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const del = async () => {
    if (!it || !confirm(`Delete “${it.name}” from the menu?`)) return;
    try {
      await api(`/api/v1/menu/items/${it.id}`, { method: "DELETE" });
      toast("ok", "Item removed");
      onDone();
      onClose();
    } catch (e) {
      toast("err", (e as Error).message);
    }
  };
  const setDefault = (idx: number) => setVariants((vs) => vs.map((v, i) => ({ ...v, isDefault: i === idx })));
  const addVariant = () => setVariants((vs) => [...vs, { name: "", price: vs.length === 0 ? f.price : "", isDefault: vs.length === 0 }]);

  return (
    <Modal open={open} onClose={onClose} title={it ? "Edit item" : "Add item"} side>
      <div className="space-y-5">
        <div className="flex gap-4">
          <ImageUpload kind="item" value={f.imageKey} onChange={(k) => set("imageKey", k)} label="Add photo" className="w-32 shrink-0 [&>button]:h-32" />
          <div className="min-w-0 flex-1 space-y-3">
            <Field label="Name"><input className={inputCls} value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="Masala Dosa" autoFocus={!it} /></Field>
            <Field label="Name in Kannada (optional)"><input className={inputCls} lang="kn" value={f.nameKn} onChange={(e) => set("nameKn", e.target.value)} placeholder="ಮಸಾಲೆ ದೋಸೆ" /></Field>
          </div>
        </div>
        <Field label="Description"><Textarea value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={300} placeholder="Crisp rice crepe with potato palya, chutney & sambar" /></Field>

        <div className="grid grid-cols-2 gap-4">
          <Field label="Category">
            <Select value={f.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
              {tree.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Prep time (min)"><input className={inputCls} inputMode="numeric" value={f.prepMinutes} onChange={(e) => set("prepMinutes", e.target.value.replace(/\D/g, ""))} /></Field>
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <div className="shrink-0">
            <p className="mb-1.5 text-sm font-semibold text-ink-700">Food type</p>
            <Segmented value={f.diet} onChange={(v) => set("diet", v)} options={[{ value: "VEG", label: "Veg" }, { value: "NON_VEG", label: "Non-veg" }, { value: "EGG", label: "Egg" }]} />
          </div>
          <Field label="GST" className="w-28">
            <Select value={f.taxBps} onChange={(e) => set("taxBps", Number(e.target.value))}>
              {GST.map((g) => <option key={g} value={g}>{g / 100}%</option>)}
            </Select>
          </Field>
        </div>

        <fieldset className="rounded-xl border p-4">
          <legend className="px-1 text-sm font-semibold">Price</legend>
          {variants.length === 0 ? (
            <Field label="Price (₹)" hint="One price for this dish. Add sizes below if it comes in Small / Large.">
              <input className={cn(inputCls, "max-w-40")} inputMode="decimal" value={f.price} onChange={(e) => set("price", e.target.value.replace(/[^\d.]/g, ""))} placeholder="90" />
            </Field>
          ) : (
            <ul className="space-y-2">
              {variants.map((v, i) => (
                <li key={i} className="flex items-center gap-2">
                  <input className={inputCls} placeholder="Size, e.g. Large" value={v.name} onChange={(e) => setVariants((vs) => vs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} aria-label="Size name" />
                  <input className={cn(inputCls, "w-28")} inputMode="decimal" placeholder="₹" value={v.price} onChange={(e) => setVariants((vs) => vs.map((x, j) => (j === i ? { ...x, price: e.target.value.replace(/[^\d.]/g, "") } : x)))} aria-label="Size price" />
                  <label className="flex shrink-0 items-center gap-1 text-xs font-semibold">
                    <input type="radio" name="default-size" checked={v.isDefault} onChange={() => setDefault(i)} className="accent-cherry-600" /> Default
                  </label>
                  <button
                    type="button"
                    aria-label="Remove size"
                    className="rounded-md p-1.5 text-ink-400 hover:bg-cream-200 hover:text-destructive"
                    onClick={() => setVariants((vs) => { const n = vs.filter((_, j) => j !== i); if (n.length && !n.some((x) => x.isDefault)) n[0].isDefault = true; return n; })}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {variants.length < 8 && (
            <Button type="button" size="sm" variant="ghost" className="mt-2" onClick={addVariant}>
              <Plus /> {variants.length ? "Add another size" : "This dish has sizes"}
            </Button>
          )}
        </fieldset>

        {tree.modifierGroups.length > 0 && (
          <fieldset className="rounded-xl border p-4">
            <legend className="px-1 text-sm font-semibold">Add-ons customers can choose</legend>
            <div className="flex flex-wrap gap-2">
              {tree.modifierGroups.map((g) => {
                const on = f.modifierGroupIds.includes(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set("modifierGroupIds", on ? f.modifierGroupIds.filter((x) => x !== g.id) : [...f.modifierGroupIds, g.id])}
                    className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold transition-colors", on ? "border-cherry-600 bg-cherry-600 text-white" : "bg-card hover:bg-cream-200")}
                  >
                    {g.name}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}

        <div>
          <p className="mb-1.5 text-sm font-semibold">Tags</p>
          <div className="flex flex-wrap gap-2">
            {TAGS.map((t) => {
              const on = f.tags.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set("tags", on ? f.tags.filter((x) => x !== t) : [...f.tags, t])}
                  className={cn("rounded-full border px-3 py-1 text-[13px] font-semibold", on ? "border-gold-500 bg-gold-50 text-gold-600" : "bg-card text-ink-500 hover:bg-cream-200")}
                >
                  {TAG_LABEL[t]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-3 rounded-xl bg-cream-100 p-4">
          <label className="flex items-center justify-between gap-3 text-sm font-semibold">
            <span>Available right now</span>
            <Switch checked={f.isAvailable} onChange={(v) => set("isAvailable", v)} label="Available" />
          </label>
          <label className="flex items-center justify-between gap-3 text-sm font-semibold">
            <span>
              Track stock
              <span className="block text-xs font-normal text-muted-foreground">Sells out automatically when it reaches 0.</span>
            </span>
            <Switch checked={f.track} onChange={(v) => set("track", v)} label="Track stock" />
          </label>
          {f.track && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="In stock"><input className={inputCls} inputMode="numeric" value={f.stockCount} onChange={(e) => set("stockCount", e.target.value.replace(/\D/g, ""))} /></Field>
              <Field label="Warn me at"><input className={inputCls} inputMode="numeric" value={f.lowStockAt} onChange={(e) => set("lowStockAt", e.target.value.replace(/\D/g, ""))} /></Field>
            </div>
          )}
        </div>

        {it && <PriceHistory itemId={it.id} />}

        <div className="sticky bottom-0 -mx-5 -mb-5 flex items-center justify-between border-t bg-card px-5 py-4">
          {it ? <Button variant="ghost" className="text-destructive" onClick={del}><Trash2 /> Delete</Button> : <span />}
          <Button onClick={save} disabled={busy || !f.name.trim() || !f.categoryId || (variants.length === 0 && f.price === "")}>
            {busy ? "Saving…" : it ? "Save changes" : "Add to menu"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ── Add-on groups ───────────────────────────────────────────────────────────
interface OptRow { name: string; price: string }

function GroupsManager({ open, groups, onClose, onDone }: { open: boolean; groups: Group[]; onClose: () => void; onDone: () => void }) {
  const [editing, setEditing] = useState<Group | "new" | null>(null);
  return (
    <>
      <Modal open={open && !editing} onClose={onClose} title="Add-ons & options">
        <p className="mb-4 text-sm text-muted-foreground">
          Groups of choices customers can add to a dish — like “Extra toppings” or “Sugar level”. Attach them to items from the item editor.
        </p>
        <ul className="space-y-2">
          {groups.map((g) => (
            <li key={g.id}>
              <button className="flex w-full items-center justify-between rounded-lg border px-4 py-3 text-left hover:bg-cream-100" onClick={() => setEditing(g)}>
                <span>
                  <b className="font-semibold">{g.name}</b>
                  <span className="block text-xs text-muted-foreground">{g.modifiers.map((m) => m.name).join(", ")}</span>
                </span>
                <Pencil className="size-4 text-ink-400" />
              </button>
            </li>
          ))}
          {groups.length === 0 && <li className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">No add-on groups yet.</li>}
        </ul>
        <Button className="mt-4" onClick={() => setEditing("new")}><Plus /> New group</Button>
      </Modal>
      {editing && <GroupEditor key={editing === "new" ? "new" : editing.id} group={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} onDone={onDone} />}
    </>
  );
}

function GroupEditor({ group, onClose, onDone }: { group?: Group; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(group?.name ?? "");
  const [min, setMin] = useState(String(group?.minSelect ?? 0));
  const [max, setMax] = useState(String(group?.maxSelect ?? 1));
  const [opts, setOpts] = useState<OptRow[]>(group ? group.modifiers.map((m) => ({ name: m.name, price: rupees(m.pricePaise) })) : [{ name: "", price: "" }]);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const json = { name, minSelect: Number(min) || 0, maxSelect: Number(max) || 1, modifiers: opts.filter((o) => o.name.trim()).map((o) => ({ name: o.name, pricePaise: toPaise(o.price) })) };
      if (group) await api(`/api/v1/menu/modifier-groups/${group.id}`, { method: "PUT", json });
      else await api("/api/v1/menu/modifier-groups", { json });
      toast("ok", "Add-on group saved");
      onDone();
      onClose();
    } catch (e) {
      toast("err", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const del = async () => {
    if (!group || !confirm(`Delete “${group.name}”?`)) return;
    try {
      await api(`/api/v1/menu/modifier-groups/${group.id}`, { method: "DELETE" });
      toast("ok", "Group deleted");
      onDone();
      onClose();
    } catch (e) {
      toast("err", (e as Error).message);
    }
  };

  return (
    <Modal open onClose={onClose} title={group ? "Edit add-on group" : "New add-on group"}>
      <div className="space-y-4">
        <Field label="Group name"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Extra toppings" autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Must choose at least" hint="0 = optional"><input className={inputCls} inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ""))} /></Field>
          <Field label="Can choose up to"><input className={inputCls} inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ""))} /></Field>
        </div>
        <div>
          <p className="mb-1.5 text-sm font-semibold">Options</p>
          <ul className="space-y-2">
            {opts.map((o, i) => (
              <li key={i} className="flex items-center gap-2">
                <input className={inputCls} placeholder="Option, e.g. Extra cheese" value={o.name} onChange={(e) => setOpts((s) => s.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} aria-label="Option name" />
                <input className={cn(inputCls, "w-24")} inputMode="decimal" placeholder="+₹" value={o.price} onChange={(e) => setOpts((s) => s.map((x, j) => (j === i ? { ...x, price: e.target.value.replace(/[^\d.]/g, "") } : x)))} aria-label="Extra price" />
                <button aria-label="Remove option" className="rounded-md p-1.5 text-ink-400 hover:text-destructive" onClick={() => setOpts((s) => s.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
              </li>
            ))}
          </ul>
          <Button size="sm" variant="ghost" className="mt-2" onClick={() => setOpts((s) => [...s, { name: "", price: "" }])}><Plus /> Add option</Button>
        </div>
        <div className="flex justify-between pt-2">
          {group ? <Button variant="ghost" className="text-destructive" onClick={del}><Trash2 /> Delete</Button> : <span />}
          <Button onClick={save} disabled={busy || !name.trim() || !opts.some((o) => o.name.trim())}>{busy ? "Saving…" : "Save"}</Button>
        </div>
      </div>
    </Modal>
  );
}
