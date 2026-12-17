import type { Metadata } from "next";
import { ToastProvider } from "@/components/ui/kit";
import { requirePage } from "@/server/auth/page-guard";
import { platformSettings } from "@/server/platform/operations";
import { SettingsForm } from "./form";

export const metadata: Metadata = { title: "Platform settings" };
export const dynamic = "force-dynamic";

export default async function PlatformSettingsPage() {
  await requirePage({ roles: ["SUPER_ADMIN"] });
  return <ToastProvider><SettingsForm initial={await platformSettings()} /></ToastProvider>;
}
