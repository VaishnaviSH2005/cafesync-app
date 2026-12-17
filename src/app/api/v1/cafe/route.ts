import { profilePatch } from "@/schemas/cafe-profile";
import { withAuth } from "@/server/auth/guard";
import { getProfile, updateProfile } from "@/server/owner/profile";

export const GET = withAuth({}, async () => Response.json(await getProfile()));
export const PATCH = withAuth({ permission: "cafe.settings.manage" }, async ({ req }) => Response.json(await updateProfile(profilePatch.parse(await req.json()))));
