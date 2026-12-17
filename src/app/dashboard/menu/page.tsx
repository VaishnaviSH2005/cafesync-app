import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { homeFor, requirePage } from "@/server/auth/page-guard";
import { runWithTenant } from "@/server/db/context";
import { menuTree } from "@/server/owner/menu";
import { MenuManager } from "./menu-manager";

export const metadata: Metadata = { title: "Menu" };
export const dynamic = "force-dynamic";

export default async function MenuPage() {
  const p = await requirePage();
  // Anyone who can manage the menu OR just flip availability (waiter, kitchen) may open it.
  if (!p.permissions.has("menu.manage") && !p.permissions.has("menu.availability")) redirect(homeFor(p));
  const tree = await runWithTenant({ cafeId: p.cafeId!, actorType: "user", actorId: p.userId }, () => menuTree());
  return <MenuManager tree={JSON.parse(JSON.stringify(tree))} canManage={p.permissions.has("menu.manage")} />;
}
