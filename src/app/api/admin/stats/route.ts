import { withAuth } from "@/server/auth/guard";
import { platformStats } from "@/server/platform/cafes";

export const GET = withAuth({ platform: true, permission: "platform.cafes.manage" }, async () => Response.json(await platformStats()));
