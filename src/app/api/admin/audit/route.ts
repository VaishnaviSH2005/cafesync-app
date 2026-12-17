import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { listAudit } from "@/server/platform/cafes";

const q = z.object({ page: z.coerce.number().int().min(1).default(1), action: z.string().max(40).optional(), cafeId: z.uuid().optional() });

export const GET = withAuth({ platform: true, permission: "platform.audit.view" }, async ({ req }) =>
  Response.json(await listAudit(q.parse(Object.fromEntries(req.nextUrl.searchParams)))),
);
