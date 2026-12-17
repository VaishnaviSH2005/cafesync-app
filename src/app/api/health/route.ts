import { checkHealth } from "@/server/platform/health";

export const dynamic = "force-dynamic";

/** Liveness/readiness probe for Docker, Nginx and uptime monitors. Reveals no internals. */
export async function GET() {
  const h = await checkHealth();
  return Response.json({ status: h.ok ? "ok" : "degraded", db: h.db }, { status: h.ok ? 200 : 503 });
}
