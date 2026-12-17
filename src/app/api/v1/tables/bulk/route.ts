import { bulkTables } from "@/schemas/tables";
import { withAuth } from "@/server/auth/guard";
import { bulkCreateTables } from "@/server/owner/tables";

export const POST = withAuth({ permission: "tables.manage" }, async ({ req }) =>
  Response.json(await bulkCreateTables(bulkTables.parse(await req.json())), { status: 201 }));
