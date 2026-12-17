import { platformSettingsInput } from "@/schemas/team";
import { actorFrom } from "@/server/http";
import { withAuth } from "@/server/auth/guard";
import { platformSettings, savePlatformSettings } from "@/server/platform/operations";

export const GET = withAuth({ platform: true }, async () => Response.json(await platformSettings()));
export const PUT = withAuth({ platform: true }, async ({ req, principal }) =>
  Response.json(await savePlatformSettings(platformSettingsInput.parse(await req.json()), actorFrom(principal, req))));
