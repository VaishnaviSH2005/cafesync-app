import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getPrincipal } from "@/server/auth/guard";
import { homeFor } from "@/server/auth/page-guard";
import { RegisterWizard } from "./wizard";

export const metadata: Metadata = { title: "Register your café" };

export default async function RegisterPage() {
  const principal = await getPrincipal();
  if (principal) redirect(homeFor(principal));
  return (
    <main className="min-h-screen bg-[radial-gradient(ellipse_at_top,var(--cream-50),var(--background)_60%)]">
      <RegisterWizard />
    </main>
  );
}
