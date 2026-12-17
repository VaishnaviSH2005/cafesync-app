import { createHash } from "node:crypto";
import { adminDb } from "@/server/db/client";
import { ApiError } from "@/server/http";

/**
 * Server side of the counter-PC print agent. The agent proves who it is with the printer's pairing
 * token (only its hash is stored) and can only ever see jobs for that one printer.
 */
async function printerFor(authorization: string | null) {
  const token = /^Bearer (cpa_[\w-]{20,})$/.exec(authorization ?? "")?.[1];
  if (!token) throw ApiError.unauthorized("Missing pairing token");
  const printer = await adminDb.printerConfig.findFirst({
    where: { agentTokenHash: createHash("sha256").update(token).digest("hex"), cafe: { status: "APPROVED", deletedAt: null } },
    select: { id: true, cafeId: true, name: true, kind: true },
  });
  if (!printer) throw ApiError.unauthorized("This pairing token is no longer valid");
  return printer;
}

/** Hand out queued jobs. A job claimed but never confirmed is offered again after a minute. */
export async function claimJobs(authorization: string | null) {
  const printer = await printerFor(authorization);
  await adminDb.printerConfig.update({ where: { id: printer.id }, data: { lastSeenAt: new Date() } });

  const stale = new Date(Date.now() - 60_000);
  const fresh = new Date(Date.now() - 12 * 3600_000); // never print yesterday's bills when a PC comes back on
  const candidates = await adminDb.printJob.findMany({
    where: { printerId: printer.id, createdAt: { gt: fresh }, attempts: { lt: 5 }, OR: [{ status: "QUEUED" }, { status: "CLAIMED", updatedAt: { lt: stale } }] },
    orderBy: { createdAt: "asc" },
    take: 5,
  });
  const jobs: { id: string; kind: string; data: string }[] = [];
  for (const j of candidates) {
    // Conditional update so two agents sharing a token never print the same job twice.
    const r = await adminDb.printJob.updateMany({ where: { id: j.id, status: j.status, updatedAt: j.updatedAt }, data: { status: "CLAIMED", attempts: { increment: 1 } } });
    if (r.count) jobs.push({ id: j.id, kind: j.kind, data: j.data });
  }
  return { printer: { name: printer.name, kind: printer.kind }, jobs };
}

export async function ackJob(authorization: string | null, jobId: string, ok: boolean, error?: string) {
  const printer = await printerFor(authorization);
  const job = await adminDb.printJob.findFirst({ where: { id: jobId, printerId: printer.id, status: "CLAIMED" } });
  if (!job) throw ApiError.notFound("Job not found");
  const status = ok ? "DONE" : job.attempts >= 5 ? "FAILED" : "QUEUED";
  await adminDb.printJob.update({ where: { id: jobId }, data: { status, error: ok ? null : (error ?? "print failed") } });
  return { status };
}
