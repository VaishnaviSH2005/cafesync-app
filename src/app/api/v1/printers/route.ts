import { printerInput } from "@/schemas/billing";
import { withAuth } from "@/server/auth/guard";
import { listPrinters, savePrinter } from "@/server/billing/print";

export const GET = withAuth({ permission: "cafe.settings.manage" }, async () => Response.json({ printers: await listPrinters() }));
export const POST = withAuth({ permission: "cafe.settings.manage" }, async ({ req }) => Response.json(await savePrinter(printerInput.parse(await req.json())), { status: 201 }));
