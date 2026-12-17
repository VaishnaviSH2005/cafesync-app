import type { Metadata } from "next";
import { ToastProvider } from "@/components/ui/kit";
import { requirePage } from "@/server/auth/page-guard";
import { listAnnouncements, listPlans } from "@/server/platform/operations";
import { Announcements } from "./announcements";

export const metadata: Metadata = { title: "Announcements" };
export const dynamic = "force-dynamic";

export default async function AnnouncementsPage() {
  await requirePage({ roles: ["SUPER_ADMIN"] });
  const [items, plans] = await Promise.all([listAnnouncements(), listPlans()]);
  return <ToastProvider><Announcements items={items} plans={plans.map((p) => ({ code: p.code, name: p.name }))} /></ToastProvider>;
}
