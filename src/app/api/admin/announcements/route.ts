import { announcementInput } from "@/schemas/team";
import { actorFrom } from "@/server/http";
import { withAuth } from "@/server/auth/guard";
import { createAnnouncement, listAnnouncements } from "@/server/platform/operations";

export const GET = withAuth({ platform: true }, async () => Response.json({ announcements: await listAnnouncements() }));
export const POST = withAuth({ platform: true }, async ({ req, principal }) =>
  Response.json(await createAnnouncement(announcementInput.parse(await req.json()), actorFrom(principal, req)), { status: 201 }));
