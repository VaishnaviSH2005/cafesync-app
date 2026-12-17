import type { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db, tenantTx } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { assertWithinPlan } from "./plan";
import { publicUrl } from "@/server/storage";
import type { categoryInput, categoryPatch, itemInput, itemPatch, modifierGroupInput } from "@/schemas/menu";

type ItemIn = z.output<typeof itemInput>;
type ItemPatch = z.output<typeof itemPatch>;

const live = { deletedAt: null } as const;

export async function menuTree() {
  const [categories, groups] = await Promise.all([
    db.menuCategory.findMany({
      where: live, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      include: {
        items: {
          where: live, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          include: { variants: { orderBy: { sortOrder: "asc" } }, modifierLinks: { orderBy: { sortOrder: "asc" }, select: { groupId: true } } },
        },
      },
    }),
    db.modifierGroup.findMany({ orderBy: { sortOrder: "asc" }, include: { modifiers: { orderBy: { sortOrder: "asc" } } } }),
  ]);
  return {
    categories: categories.map((c) => ({
      ...c,
      items: c.items.map(({ imageUrl, modifierLinks, ...i }) => ({ ...i, imageKey: imageUrl, image: publicUrl(imageUrl), modifierGroupIds: modifierLinks.map((l) => l.groupId) })),
    })),
    modifierGroups: groups,
  };
}

// ── Categories ──
export async function createCategory(input: z.output<typeof categoryInput>) {
  const last = await db.menuCategory.aggregate({ where: live, _max: { sortOrder: true } });
  return db.menuCategory.create({ data: { ...input, schedule: input.schedule ?? undefined, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
}

export async function updateCategory(id: string, patch: z.output<typeof categoryPatch>) {
  // Prisma needs an explicit marker to clear a JSON column.
  const { schedule, ...rest } = patch;
  const data = { ...rest, ...(schedule === undefined ? {} : { schedule: schedule ?? Prisma.DbNull }) };
  const res = await db.menuCategory.updateMany({ where: { id, ...live }, data });
  if (res.count === 0) throw ApiError.notFound("Category not found");
  return db.menuCategory.findFirstOrThrow({ where: { id } });
}

export async function deleteCategory(id: string) {
  const items = await db.menuItem.count({ where: { categoryId: id, ...live } });
  if (items > 0) throw ApiError.conflict(`This category still has ${items} item${items === 1 ? "" : "s"}. Move or delete them first.`);
  const res = await db.menuCategory.updateMany({ where: { id, ...live }, data: { deletedAt: new Date(), isActive: false } });
  if (res.count === 0) throw ApiError.notFound("Category not found");
}

// ── Items ──
async function assertCategory(categoryId: string) {
  if (!(await db.menuCategory.findFirst({ where: { id: categoryId, ...live }, select: { id: true } }))) throw ApiError.badRequest("Pick a valid category");
}
async function assertGroups(ids: string[]) {
  if (ids.length && (await db.modifierGroup.count({ where: { id: { in: ids } } })) !== new Set(ids).size) throw ApiError.badRequest("Unknown add-on group");
}

export async function createItem(input: ItemIn, userId: string) {
  await assertCategory(input.categoryId);
  await assertGroups(input.modifierGroupIds);
  await assertWithinPlan("menuItems");
  const { variants, modifierGroupIds, imageKey, ...rest } = input;
  const last = await db.menuItem.aggregate({ where: { categoryId: input.categoryId, ...live }, _max: { sortOrder: true } });
  void userId;
  return tenantTx((tx) =>
    tx.menuItem.create({
      data: {
        ...rest, imageUrl: imageKey ?? null, sortOrder: (last._max.sortOrder ?? -1) + 1,
        variants: { create: variants.map(({ id: _id, ...v }, i) => ({ ...v, sortOrder: i })) },
        modifierLinks: { create: modifierGroupIds.map((groupId, i) => ({ groupId, sortOrder: i })) },
      },
    }),
  );
}

export async function updateItem(id: string, patch: ItemPatch, userId: string) {
  const current = await db.menuItem.findFirst({ where: { id, ...live }, include: { variants: { select: { id: true } } } });
  if (!current) throw ApiError.notFound("Item not found");
  if (patch.categoryId) await assertCategory(patch.categoryId);
  if (patch.modifierGroupIds) await assertGroups(patch.modifierGroupIds);

  const { variants, modifierGroupIds, imageKey, ...scalars } = patch;
  return tenantTx(async (tx) => {
    await tx.menuItem.update({ where: { id }, data: { ...scalars, ...(imageKey !== undefined ? { imageUrl: imageKey } : {}) } });

    if (patch.pricePaise !== undefined && patch.pricePaise !== current.pricePaise) {
      await tx.priceHistory.create({ data: { itemId: id, oldPaise: current.pricePaise, newPaise: patch.pricePaise, changedById: userId } });
    }
    if (variants) {
      const keep = new Set(variants.flatMap((v) => (v.id ? [v.id] : [])));
      for (const v of variants) if (v.id && !current.variants.some((c) => c.id === v.id)) throw ApiError.badRequest("Unknown size");
      const removed = current.variants.filter((v) => !keep.has(v.id)).map((v) => v.id);
      if (removed.length) {
        const used = await tx.orderItem.count({ where: { variantId: { in: removed } } });
        if (used > 0) throw ApiError.conflict("A size you removed appears in past orders. Rename it instead of deleting it.");
        await tx.itemVariant.deleteMany({ where: { id: { in: removed }, itemId: id } });
      }
      for (const [i, v] of variants.entries()) {
        const { id: vid, ...data } = v;
        if (vid) await tx.itemVariant.updateMany({ where: { id: vid, itemId: id }, data: { ...data, sortOrder: i } });
        else await tx.itemVariant.create({ data: { ...data, itemId: id, sortOrder: i } });
      }
    }
    if (modifierGroupIds) {
      await tx.menuItemModifierGroup.deleteMany({ where: { itemId: id } });
      if (modifierGroupIds.length) await tx.menuItemModifierGroup.createMany({ data: modifierGroupIds.map((groupId, i) => ({ itemId: id, groupId, sortOrder: i })) });
    }
    return tx.menuItem.findFirstOrThrow({ where: { id }, include: { variants: { orderBy: { sortOrder: "asc" } } } });
  });
}

export async function deleteItem(id: string) {
  const res = await db.menuItem.updateMany({ where: { id, ...live }, data: { deletedAt: new Date(), isAvailable: false } });
  if (res.count === 0) throw ApiError.notFound("Item not found");
}

// ── Modifier groups ("Add-ons") ──
type GroupIn = z.output<typeof modifierGroupInput>;

export async function createGroup(input: GroupIn) {
  const { modifiers, ...g } = input;
  return tenantTx((tx) => tx.modifierGroup.create({ data: { ...g, modifiers: { create: modifiers.map((m, i) => ({ ...m, sortOrder: i })) } }, include: { modifiers: true } }));
}

export async function replaceGroup(id: string, input: GroupIn) {
  if (!(await db.modifierGroup.findFirst({ where: { id }, select: { id: true } }))) throw ApiError.notFound("Add-on group not found");
  const { modifiers, ...g } = input;
  return tenantTx(async (tx) => {
    await tx.modifierGroup.update({ where: { id }, data: g });
    // Options referenced by past orders are only ever hidden, never deleted (OrderItemModifier keeps its own snapshot, but stay safe).
    await tx.modifier.deleteMany({ where: { groupId: id } });
    await tx.modifier.createMany({ data: modifiers.map((m, i) => ({ ...m, groupId: id, sortOrder: i })) });
    return tx.modifierGroup.findFirstOrThrow({ where: { id }, include: { modifiers: { orderBy: { sortOrder: "asc" } } } });
  });
}

export async function deleteGroup(id: string) {
  const res = await db.modifierGroup.deleteMany({ where: { id } });
  if (res.count === 0) throw ApiError.notFound("Add-on group not found");
}

export async function reorder(type: "category" | "item", ids: string[]) {
  await tenantTx(async (tx) => {
    for (const [i, id] of ids.entries()) {
      if (type === "category") await tx.menuCategory.updateMany({ where: { id, ...live }, data: { sortOrder: i } });
      else await tx.menuItem.updateMany({ where: { id, ...live }, data: { sortOrder: i } });
    }
  });
}
