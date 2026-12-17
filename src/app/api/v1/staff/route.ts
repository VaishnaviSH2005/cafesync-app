import { staffInput } from "@/schemas/team";
import { staffFrom } from "@/server/activity";
import { withAuth } from "@/server/auth/guard";
import { createStaff, listStaff } from "@/server/owner/staff";

export const GET = withAuth({ permission: "staff.manage" }, async () => Response.json({ staff: await listStaff() }));
export const POST = withAuth({ permission: "staff.manage" }, async ({ req, principal }) => {
  const created = await createStaff(staffInput.parse(await req.json()), { ...staffFrom(principal), permissions: principal.permissions });
  return Response.json(created, { status: 201, headers: { "Cache-Control": "no-store" } });
});
