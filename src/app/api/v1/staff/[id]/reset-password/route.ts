import { z } from "zod";
import { staffFrom } from "@/server/activity";
import { withAuth } from "@/server/auth/guard";
import { resetStaffPassword } from "@/server/owner/staff";

export const POST = withAuth<{ id: string }>({ permission: "staff.manage" }, async ({ params, principal }) =>
  Response.json(await resetStaffPassword(z.uuid().parse(params.id), { ...staffFrom(principal), permissions: principal.permissions }), { headers: { "Cache-Control": "no-store" } }));
