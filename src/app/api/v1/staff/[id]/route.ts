import { z } from "zod";
import { staffPatch } from "@/schemas/team";
import { staffFrom } from "@/server/activity";
import { withAuth } from "@/server/auth/guard";
import { removeStaff, updateStaff } from "@/server/owner/staff";

type P = { id: string };
export const PATCH = withAuth<P>({ permission: "staff.manage" }, async ({ req, params, principal }) => {
  await updateStaff(z.uuid().parse(params.id), staffPatch.parse(await req.json()), { ...staffFrom(principal), permissions: principal.permissions });
  return Response.json({ ok: true });
});
export const DELETE = withAuth<P>({ permission: "staff.manage" }, async ({ params, principal }) => {
  await removeStaff(z.uuid().parse(params.id), { ...staffFrom(principal), permissions: principal.permissions });
  return Response.json({ ok: true });
});
