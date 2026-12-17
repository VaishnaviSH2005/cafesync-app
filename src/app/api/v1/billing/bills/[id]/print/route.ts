import { z } from "zod";
import { withAuth } from "@/server/auth/guard";
import { reprint } from "@/server/owner/billing";

export const POST = withAuth<{ id: string }>({ permission: "billing.collect" }, async ({ params }) => Response.json(await reprint(z.uuid().parse(params.id))));
