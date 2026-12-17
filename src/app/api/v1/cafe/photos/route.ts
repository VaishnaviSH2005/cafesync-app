import { photoInput } from "@/schemas/cafe-profile";
import { withAuth } from "@/server/auth/guard";
import { addPhoto, listPhotos } from "@/server/owner/profile";

export const GET = withAuth({}, async () => Response.json(await listPhotos()));
export const POST = withAuth({ permission: "cafe.settings.manage" }, async ({ req }) => Response.json(await addPhoto(photoInput.parse(await req.json())), { status: 201 }));
