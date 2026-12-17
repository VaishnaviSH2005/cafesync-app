import type { Metadata } from "next";
import { ToastProvider } from "@/components/ui/kit";
import { requirePage } from "@/server/auth/page-guard";
import { supportInbox } from "@/server/platform/operations";
import { Inbox } from "./inbox";

export const metadata: Metadata = { title: "Support inbox" };
export const dynamic = "force-dynamic";

export default async function SupportPage() {
  await requirePage({ roles: ["SUPER_ADMIN"] });
  return <ToastProvider><Inbox tickets={await supportInbox()} /></ToastProvider>;
}
