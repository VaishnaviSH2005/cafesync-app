import { withAuth } from "@/server/auth/guard";
import { exportMenuCsv } from "@/server/owner/menu-tools";

export const GET = withAuth({ permission: "menu.manage" }, async () =>
  new Response(await exportMenuCsv(), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="menu.csv"' } }));
