import { menuCsv, parseMenuCsv, repriced, type MenuRow, type ParsedRow } from "@/lib/menu-csv";
import { logActivity, type Staff } from "@/server/activity";
import { db, tenantTx } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { assertWithinPlan } from "./plan";

const live = { deletedAt: null } as const;
const key = (category: string, name: string) => `${category.trim().toLowerCase()}|${name.trim().toLowerCase()}`;

async function currentMenu() {
  return db.menuCategory.findMany({
    where: live,
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: { items: { where: live, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { variants: { orderBy: { sortOrder: "asc" } } } } },
  });
}

export async function exportMenuCsv() {
  const menu = await currentMenu();
  const rows: MenuRow[] = menu.flatMap((c) =>
    c.items.map((i) => ({
      category: c.name, categoryKn: c.nameKn, name: i.name, nameKn: i.nameKn, description: i.description, pricePaise: i.pricePaise,
      sizes: i.variants.map((v) => ({ name: v.name, pricePaise: v.pricePaise })), diet: i.diet, taxBps: i.taxBps, prepMinutes: i.prepMinutes,
      station: i.station, tags: i.tags, isAvailable: i.isAvailable,
    })),
  );
  return menuCsv(rows);
}

/** What an import would do, line by line. Dishes are matched by category + name. */
export async function previewImport(csv: string) {
  const { rows, error } = parseMenuCsv(csv);
  if (error) throw ApiError.badRequest(error);
  const menu = await currentMenu();
  const existing = new Map(menu.flatMap((c) => c.items.map((i) => [key(c.name, i.name), i] as const)));
  const lines = rows.map((r: ParsedRow) => {
    const match = existing.get(key(r.row.category, r.row.name));
    return {
      line: r.line, category: r.row.category, name: r.row.name, pricePaise: r.row.pricePaise, errors: r.errors,
      action: r.errors.length ? ("error" as const) : match ? ("update" as const) : ("create" as const),
      oldPaise: match?.pricePaise ?? null,
    };
  });
  return {
    lines,
    create: lines.filter((l) => l.action === "create").length,
    update: lines.filter((l) => l.action === "update").length,
    errors: lines.filter((l) => l.action === "error").length,
  };
}

/** All or nothing: a file with any bad line changes nothing. */
export async function applyImport(csv: string, staff: Staff) {
  const preview = await previewImport(csv);
  if (preview.errors) throw ApiError.badRequest(`Fix ${preview.errors} line(s) with problems first`);
  if (preview.create) await assertWithinPlan("menuItems", preview.create);
  const { rows } = parseMenuCsv(csv);
  const menu = await currentMenu();
  const categories = new Map(menu.map((c) => [c.name.trim().toLowerCase(), c.id]));
  const items = new Map(menu.flatMap((c) => c.items.map((i) => [key(c.name, i.name), i] as const)));
  let order = menu.length;

  await tenantTx(
    async (tx) => {
      for (const [index, { row }] of rows.entries()) {
        let categoryId = categories.get(row.category.toLowerCase());
        if (!categoryId) {
          categoryId = (await tx.menuCategory.create({ data: { name: row.category, nameKn: row.categoryKn, sortOrder: order++ }, select: { id: true } })).id;
          categories.set(row.category.toLowerCase(), categoryId);
        }
        const { category: _c, categoryKn: _k, sizes, ...data } = row;
        const found = items.get(key(row.category, row.name));
        if (!found) {
          await tx.menuItem.create({
            data: { ...data, categoryId, sortOrder: 1000 + index, variants: { create: sizes.map((s, i) => ({ ...s, isDefault: i === 0, sortOrder: i })) } },
          });
          continue;
        }
        await tx.menuItem.update({ where: { id: found.id }, data: { ...data, categoryId } });
        if (found.pricePaise !== row.pricePaise) await tx.priceHistory.create({ data: { itemId: found.id, oldPaise: found.pricePaise, newPaise: row.pricePaise, changedById: staff.userId } });
        // Sizes are matched by name; ones missing from the file are left alone (they may be on past bills).
        for (const [i, s] of sizes.entries()) {
          const size = found.variants.find((v) => v.name.toLowerCase() === s.name.toLowerCase());
          if (size) await tx.itemVariant.update({ where: { id: size.id }, data: { pricePaise: s.pricePaise, sortOrder: i } });
          else await tx.itemVariant.create({ data: { ...s, itemId: found.id, isDefault: !found.variants.length && i === 0, sortOrder: found.variants.length + i } });
        }
      }
    },
    { timeout: 60_000 },
  );
  await logActivity(staff, "menu.import", "Menu", "menu", { created: preview.create, updated: preview.update });
  return { created: preview.create, updated: preview.update };
}

async function copyItem(tx: Parameters<Parameters<typeof tenantTx>[0]>[0], id: string, categoryId?: string, rename = true) {
  const item = await tx.menuItem.findFirstOrThrow({ where: { id }, include: { variants: true, modifierLinks: true } });
  const { id: _id, cafeId: _cafe, createdAt: _c, updatedAt: _u, deletedAt: _d, variants, modifierLinks, schedule, categoryId: own, name, ...data } = item;
  return tx.menuItem.create({
    data: {
      ...data,
      ...(schedule === null ? {} : { schedule }),
      categoryId: categoryId ?? own,
      name: rename ? `${name} (copy)`.slice(0, 80) : name,
      sortOrder: item.sortOrder + 1,
      variants: { create: variants.map((v) => ({ name: v.name, nameKn: v.nameKn, pricePaise: v.pricePaise, isDefault: v.isDefault, sortOrder: v.sortOrder })) },
      modifierLinks: { create: modifierLinks.map((l) => ({ groupId: l.groupId, sortOrder: l.sortOrder })) },
    },
    select: { id: true },
  });
}

export async function duplicateItem(id: string) {
  if (!(await db.menuItem.findFirst({ where: { id, ...live }, select: { id: true } }))) throw ApiError.notFound("Item not found");
  await assertWithinPlan("menuItems");
  return tenantTx((tx) => copyItem(tx, id));
}

export async function duplicateCategory(id: string) {
  const category = await db.menuCategory.findFirst({ where: { id, ...live }, include: { items: { where: live, select: { id: true } } } });
  if (!category) throw ApiError.notFound("Category not found");
  if (category.items.length) await assertWithinPlan("menuItems", category.items.length);
  return tenantTx(
    async (tx) => {
      // Starts hidden so guests don't see two of everything while it's being edited.
      const copy = await tx.menuCategory.create({
        data: { name: `${category.name} (copy)`.slice(0, 60), nameKn: category.nameKn, schedule: category.schedule ?? undefined, isActive: false, sortOrder: category.sortOrder + 1 },
        select: { id: true },
      });
      for (const item of category.items) await copyItem(tx, item.id, copy.id, false);
      return copy;
    },
    { timeout: 60_000 },
  );
}

export interface PriceChange { categoryIds: string[]; type: "PERCENT" | "FLAT"; value: number; roundTo: number; apply: boolean }

export async function changePrices(input: PriceChange, staff: Staff) {
  const items = await db.menuItem.findMany({
    where: { ...live, ...(input.categoryIds.length ? { categoryId: { in: input.categoryIds } } : {}) },
    orderBy: { name: "asc" },
    include: { variants: true },
  });
  const changes = items
    .map((i) => ({
      id: i.id, name: i.name, oldPaise: i.pricePaise, newPaise: repriced(i.pricePaise, input, input.roundTo),
      variants: i.variants.map((v) => ({ id: v.id, oldPaise: v.pricePaise, newPaise: repriced(v.pricePaise, input, input.roundTo) })),
    }))
    .filter((c) => c.oldPaise !== c.newPaise || c.variants.some((v) => v.oldPaise !== v.newPaise));

  if (input.apply && changes.length) {
    await tenantTx(
      async (tx) => {
        for (const c of changes) {
          if (c.oldPaise !== c.newPaise) {
            await tx.menuItem.update({ where: { id: c.id }, data: { pricePaise: c.newPaise } });
            await tx.priceHistory.create({ data: { itemId: c.id, oldPaise: c.oldPaise, newPaise: c.newPaise, changedById: staff.userId } });
          }
          for (const v of c.variants) if (v.oldPaise !== v.newPaise) await tx.itemVariant.update({ where: { id: v.id }, data: { pricePaise: v.newPaise } });
        }
      },
      { timeout: 60_000 },
    );
    await logActivity(staff, "menu.prices", "Menu", "menu", { items: changes.length, type: input.type, value: input.value });
  }
  return { changes: changes.map(({ id, name, oldPaise, newPaise }) => ({ id, name, oldPaise, newPaise })), applied: input.apply };
}

export async function priceHistory(itemId: string) {
  const rows = await db.priceHistory.findMany({ where: { itemId }, orderBy: { createdAt: "desc" }, take: 20, include: { changedBy: { select: { name: true } } } });
  return rows.map((r) => ({ id: r.id, oldPaise: r.oldPaise, newPaise: r.newPaise, at: r.createdAt.toISOString(), by: r.changedBy?.name ?? null }));
}
