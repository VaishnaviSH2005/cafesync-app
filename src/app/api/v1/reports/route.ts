import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { parseRange, reportCsv, salesReport, SECTIONS } from "@/server/owner/reports";

const query = z.object({ from: z.string().optional(), to: z.string().optional(), by: z.enum(["day", "week", "month"]).default("day"), csv: z.enum(SECTIONS).optional() });

export const GET = withAuth({ permission: "reports.view" }, async ({ req }) => {
  const q = query.parse(Object.fromEntries(req.nextUrl.searchParams));
  const report = await salesReport(parseRange(q.from, q.to), q.by);
  if (!q.csv) return Response.json(report, { headers: { "Cache-Control": "no-store" } });
  return new Response(reportCsv(report, q.csv), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${q.csv}_${report.range.from}_${report.range.to}.csv"` },
  });
});
