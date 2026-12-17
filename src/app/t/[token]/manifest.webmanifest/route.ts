import { brandColor } from "@/lib/color";
import { PWA_ICONS } from "@/lib/pwa-icons";
import { scanTable } from "@/server/platform/ordering";

/** A table's own web app: the café's name and colour, opening straight on its menu. */
export async function GET(_req: Request, ctx: RouteContext<"/t/[token]/manifest.webmanifest">) {
  const { token } = await ctx.params;
  const data = await scanTable(token).catch(() => null);
  if (!data) return new Response("Not found", { status: 404 });
  return Response.json(
    {
      name: data.cafe.name,
      short_name: data.cafe.name.slice(0, 24),
      start_url: `/t/${token}`,
      scope: "/",
      display: "standalone",
      background_color: "#fbf5ea",
      theme_color: brandColor(data.cafe.accent),
      icons: PWA_ICONS,
    },
    { headers: { "Content-Type": "application/manifest+json" } },
  );
}
