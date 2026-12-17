import type { Metadata } from "next";
import { ToastProvider } from "@/components/ui/kit";
import { requirePage } from "@/server/auth/page-guard";
import { runWithTenant } from "@/server/db/context";
import { staffFrom } from "@/server/activity";
import { activityLog, grantable, listStaff, recentShifts } from "@/server/owner/staff";
import { StaffManager } from "./manager";

export const metadata: Metadata = { title: "Staff" };
export const dynamic = "force-dynamic";

export default async function StaffPage() {
  const p = await requirePage({ permission: "staff.manage" });
  const data = await runWithTenant({ cafeId: p.cafeId!, actorType: "user", actorId: p.userId }, async () => ({
    staff: await listStaff(),
    shifts: await recentShifts(),
    activity: await activityLog(),
  }));
  return (
    <ToastProvider>
      <StaffManager
        {...JSON.parse(JSON.stringify(data))}
        me={{ id: p.userId, role: p.role }}
        grantable={grantable({ ...staffFrom(p), permissions: p.permissions })}
      />
    </ToastProvider>
  );
}
