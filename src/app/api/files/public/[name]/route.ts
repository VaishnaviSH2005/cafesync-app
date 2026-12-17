import type { NextRequest } from "next/server";
import { readFileByKey } from "@/server/storage";

/** Public images (café logo, cover). Keys are 128-bit random, so there is nothing to enumerate. */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/files/public/[name]">) {
  const { name } = await ctx.params;
  const file = await readFileByKey(`public/${name}`);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.data), {
    headers: {
      "Content-Type": file.mimeType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
