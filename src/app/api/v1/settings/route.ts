import { settingsPatch } from "@/schemas/settings";
import { staffFrom } from "@/server/activity";
import { withAuth } from "@/server/auth/guard";
import { getSettings, updateSettings } from "@/server/owner/settings";

export const GET = withAuth({ permission: "cafe.settings.manage" }, async () => Response.json(await getSettings()));
export const PATCH = withAuth({ permission: "cafe.settings.manage" }, async ({ req, principal }) =>
  Response.json(await updateSettings(settingsPatch.parse(await req.json()), staffFrom(principal), principal.permissions.has("cafe.billing.manage"))));
