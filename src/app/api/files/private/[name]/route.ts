import type { NextRequest } from "next/server";
import { verifyFileSignature } from "@/server/security/signed";
import { readFileByKey } from "@/server/storage";

/** Private documents: only reachable with an unexpired HMAC-signed link minted for an authorised admin. */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/files/private/[name]">) {
  const { name } = await ctx.params;
  const key = `private/${name}`;
  const exp = Number(req.nextUrl.searchParams.get("exp"));
  const sig = req.nextUrl.searchParams.get("sig") ?? "";
  if (!Number.isFinite(exp) || !verifyFileSignature(key, exp, sig)) return new Response("Link expired or invalid", { status: 403 });

  const file = await readFileByKey(key);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.data), {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "frame-ancestors 'self'; script-src 'none'",
    },
  });
}
