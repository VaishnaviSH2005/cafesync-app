import { z } from "zod";
import { agentAckInput } from "@/schemas/billing";
import { publicRoute } from "@/server/http";
import { ackJob } from "@/server/platform/print-agent";

export const POST = publicRoute({ name: "agent-ack", limit: 240, windowSec: 60 }, async (req, ctx: RouteContext<"/api/agent/jobs/[id]">) => {
  const { id } = await ctx.params;
  const { ok, error } = agentAckInput.parse(await req.json());
  return Response.json(await ackJob(req.headers.get("authorization"), z.uuid().parse(id), ok, error));
});
