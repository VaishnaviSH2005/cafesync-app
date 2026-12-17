import type { PublicMenuCategory } from "@/components/menu-view";
import { cafeSettings, happyPercent, happyPrice, inWindow, parseSchedule } from "@/lib/cafe-settings";
import { db } from "@/server/db/client";
import { menuTree } from "@/server/owner/menu";

/** The menu in the same shape the diner sees, so staff ordering reuses the same item dialog. */
export async function staffMenu(): Promise<PublicMenuCategory[]> {
  const { categories, modifierGroups } = await menuTree();
  const cafe = await db.cafe.findFirstOrThrow({ select: { settings: true } });
  const { happyHour } = cafeSettings(cafe.settings);
  return categories
    .filter((c) => { const s = parseSchedule(c.schedule); return c.isActive && (!s || inWindow(s)); })
    .map((c) => { const off = happyPercent(happyHour, c.id); return {
      id: c.id, name: c.name, nameKn: c.nameKn,
      items: c.items.map((i) => ({
        offPercent: off,
        id: i.id, name: i.name, nameKn: i.nameKn, description: i.description, descriptionKn: i.descriptionKn, image: i.image,
        diet: i.diet, pricePaise: happyPrice(i.pricePaise, off), tags: i.tags, prepMinutes: i.prepMinutes,
        isAvailable: i.isAvailable && (i.stockCount == null || i.stockCount > 0),
        variants: i.variants.map((v) => ({ id: v.id, name: v.name, nameKn: v.nameKn, pricePaise: happyPrice(v.pricePaise, off), isDefault: v.isDefault })),
        groups: i.modifierGroupIds.flatMap((gid) => {
          const g = modifierGroups.find((x) => x.id === gid);
          return g ? [{ id: g.id, name: g.name, nameKn: g.nameKn, minSelect: g.minSelect, maxSelect: g.maxSelect,
            options: g.modifiers.filter((m) => m.isAvailable).map((m) => ({ id: m.id, name: m.name, nameKn: m.nameKn, pricePaise: m.pricePaise })) }] : [];
        }),
      })),
    }; })
    .filter((c) => c.items.length > 0);
}
