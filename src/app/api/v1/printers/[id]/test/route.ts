import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { testPrint } from "@/server/billing/print";

export const POST = withAuth<{ id: string }>({ permission: "cafe.settings.manage" }, async ({ params }) =>
  Response.json(await testPrint(z.uuid().parse(params.id)), { status: 201 }));
