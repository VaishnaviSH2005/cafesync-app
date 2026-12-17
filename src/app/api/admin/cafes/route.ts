import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { listCafes, SORTABLE } from "@/server/platform/cafes";

const q = z.object({
  q: z.string().max(100).optional(),
  status: z.enum(["PENDING", "APPROVED", "REJECTED", "SUSPENDED"]).optional(),
  city: z.string().max(60).optional(),
  plan: z.string().max(20).optional(),
  sort: z.enum(SORTABLE).optional(),
  dir: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(5).max(100).optional(),
});

export const GET = withAuth({ platform: true, permission: "platform.cafes.manage" }, async ({ req }) =>
  Response.json(await listCafes(q.parse(Object.fromEntries(req.nextUrl.searchParams)))),
);
