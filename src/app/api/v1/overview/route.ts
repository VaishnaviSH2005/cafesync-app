import { withAuth } from "@/server/auth/guard";
import { getOverview } from "@/server/owner/overview";

export const GET = withAuth({}, async () => Response.json(await getOverview()));
