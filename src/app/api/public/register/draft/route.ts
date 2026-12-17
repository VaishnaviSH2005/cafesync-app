import { z } from "zod";
import { publicRoute } from "@/server/http";
import { getDraft, saveDraftValues } from "@/server/platform/registration";

const putBody = z.object({ values: z.record(z.string(), z.unknown()), step: z.number().int().min(0).max(4) });

/** Restore an in-progress registration (values, step, uploaded files, verified phone). */
export const GET = publicRoute({ name: "draft-get", limit: 120, windowSec: 600 }, async () => {
  const draft = await getDraft();
  if (!draft) return Response.json({ values: {}, step: 0, files: [], verifiedPhone: null });
  return Response.json({ values: draft.data.values, step: draft.step, files: draft.data.files, verifiedPhone: draft.data.verifiedPhone ?? null });
});

/** Autosave. Passwords are rejected server-side regardless of what the client sends. */
export const PUT = publicRoute({ name: "draft-put", limit: 240, windowSec: 600 }, async (req) => {
  const { values, step } = putBody.parse(await req.json());
  const data = await saveDraftValues(values, step);
  return Response.json({ saved: true, verifiedPhone: data.verifiedPhone ?? null });
});
