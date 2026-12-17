import Link from "next/link";
import { Brand } from "@/components/brand";
import { AdminNav } from "@/components/admin/nav";
import { Button } from "@/components/ui/button";
import { signOut } from "@/server/auth";
import { requirePage } from "@/server/auth/page-guard";
import { cafeStatusCounts } from "@/server/platform/stats";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const p = await requirePage({ roles: ["SUPER_ADMIN"] });
  const counts = await cafeStatusCounts();

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[15.5rem_1fr]">
      <aside className="border-b bg-card lg:sticky lg:top-0 lg:h-screen lg:border-r lg:border-b-0">
        <div className="flex h-full flex-col gap-6 p-4 lg:p-5">
          <div className="flex items-center justify-between lg:block">
            <Link href="/admin"><Brand /></Link>
            <span className="rounded-full bg-cherry-50 px-2 py-0.5 text-[11px] font-bold tracking-wider text-cherry-700 uppercase lg:mt-2 lg:inline-block">Super Admin</span>
          </div>
          <AdminNav pending={counts.PENDING} />
          <div className="mt-auto hidden border-t pt-4 lg:block">
            <p className="truncate text-sm font-semibold">{p.name}</p>
            <p className="truncate text-xs text-muted-foreground">{p.email}</p>
            <form action={async () => { "use server"; await signOut({ redirectTo: "/login" }); }} className="mt-3">
              <Button variant="outline" size="sm" type="submit" className="w-full">Sign out</Button>
            </form>
          </div>
        </div>
      </aside>
      <div className="min-w-0 px-5 py-8 sm:px-8 lg:px-10">{children}</div>
    </div>
  );
}
