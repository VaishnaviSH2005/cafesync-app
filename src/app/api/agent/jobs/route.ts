import { publicRoute } from "@/server/http";
import { claimJobs } from "@/server/platform/print-agent";

/** The counter PC asks: anything to print? */
export const GET = publicRoute({ name: "agent-jobs", limit: 120, windowSec: 60 }, async (req) =>
  Response.json(await claimJobs(req.headers.get("authorization")), { headers: { "Cache-Control": "no-store" } }));
