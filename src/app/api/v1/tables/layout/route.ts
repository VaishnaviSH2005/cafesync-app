import { layoutInput } from "@/schemas/tables";
import { withAuth } from "@/server/auth/guard";
import { saveLayout } from "@/server/owner/tables";

export const PUT = withAuth({ permission: "tables.manage" }, async ({ req }) => Response.json(await saveLayout(layoutInput.parse(await req.json()))));
