import { importInput } from "@/schemas/menu";
import { staffFrom } from "@/server/activity";
import { withAuth } from "@/server/auth/guard";
import { applyImport, previewImport } from "@/server/owner/menu-tools";

export const POST = withAuth({ permission: "menu.manage" }, async ({ req, principal }) => {
  const { csv, apply } = importInput.parse(await req.json());
  return Response.json(apply ? await applyImport(csv, staffFrom(principal)) : await previewImport(csv));
});
