import { adminDb } from "@/server/db/client";

export async function checkHealth() {
  const started = Date.now();
  try {
    await adminDb.$queryRaw`SELECT 1`;
    return { ok: true, db: "up", latencyMs: Date.now() - started };
  } catch {
    return { ok: false, db: "down", latencyMs: Date.now() - started };
  }
}
