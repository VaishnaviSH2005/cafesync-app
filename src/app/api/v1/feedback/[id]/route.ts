import { z } from "zod";
import { feedbackReply } from "@/schemas/team";
import { withAuth } from "@/server/auth/guard";
import { replyFeedback } from "@/server/owner/care";

export const PATCH = withAuth<{ id: string }>({ permission: "feedback.reply" }, async ({ req, params }) => {
  await replyFeedback(z.uuid().parse(params.id), feedbackReply.parse(await req.json()).reply);
  return Response.json({ ok: true });
});
