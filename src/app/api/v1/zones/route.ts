import { zoneInput } from "@/schemas/tables";
import { withAuth } from "@/server/auth/guard";
import { createZone } from "@/server/owner/tables";

export const POST = withAuth({ permission: "tables.manage" }, async ({ req }) =>
  Response.json(await createZone(zoneInput.parse(await req.json()).name), { status: 201 }));
