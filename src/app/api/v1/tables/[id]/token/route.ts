import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { ApiError } from "@/server/http";
import { regenerateToken } from "@/server/owner/tables";

export const POST = withAuth<{ id: string }>({ permission: "tables.manage" }, async ({ params }) => {
  const id = z.uuid().safeParse(params.id);
  if (!id.success) throw ApiError.notFound("Table not found");
  return Response.json(await regenerateToken(id.data));
});
