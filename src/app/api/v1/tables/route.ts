import { tableInput } from "@/schemas/tables";
import { withAuth } from "@/server/auth/guard";
import { createTable, listTables } from "@/server/owner/tables";

export const GET = withAuth({ permission: ["tables.manage", "orders.view", "reservations.manage"] }, async () => Response.json(await listTables()));
export const POST = withAuth({ permission: "tables.manage" }, async ({ req }) =>
  Response.json(await createTable(tableInput.parse(await req.json())), { status: 201 }));
