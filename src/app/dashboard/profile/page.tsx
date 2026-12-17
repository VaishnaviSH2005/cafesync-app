import type { Metadata } from "next";
import { requirePage } from "@/server/auth/page-guard";
import { runWithTenant } from "@/server/db/context";
import { getProfile, listPhotos } from "@/server/owner/profile";
import { ProfileEditor } from "./profile-editor";

export const metadata: Metadata = { title: "Café profile" };
export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const p = await requirePage({ permission: "cafe.settings.manage" });
  const data = await runWithTenant({ cafeId: p.cafeId!, actorType: "user", actorId: p.userId }, async () => ({ profile: await getProfile(), photos: await listPhotos() }));
  return <ProfileEditor profile={JSON.parse(JSON.stringify(data.profile))} photos={data.photos} />;
}
