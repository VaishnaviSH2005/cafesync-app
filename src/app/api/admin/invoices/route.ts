import { withAuth } from "@/server/auth/guard";
import { listInvoices } from "@/server/platform/operations";

export const GET = withAuth({ platform: true }, async () => Response.json(await listInvoices()));
