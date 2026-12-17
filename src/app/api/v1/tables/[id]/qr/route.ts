import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { ApiError } from "@/server/http";
import { qrFor } from "@/server/owner/tables";

/** GET /api/v1/tables/:id/qr?format=svg|png[&download=1] */
export const GET = withAuth<{ id: string }>({ permission: "tables.manage" }, async ({ req, params }) => {
  const id = z.uuid().safeParse(params.id);
  if (!id.success) throw ApiError.notFound("Table not found");
  const format = req.nextUrl.searchParams.get("format") === "png" ? "png" : "svg";
  const qr = await qrFor(id.data, format, req.nextUrl.origin);
  const headers: Record<string, string> = { "Content-Type": qr.type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  if (req.nextUrl.searchParams.get("download")) headers["Content-Disposition"] = `attachment; filename="table-${qr.number}-qr.${format}"`;
  return new Response(typeof qr.body === "string" ? qr.body : new Uint8Array(qr.body), { headers });
});
