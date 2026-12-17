import { errorResponse, ApiError } from "@/server/http";
import { sendDailySummaries } from "@/server/platform/daily-summary";
import { safeEqual } from "@/server/security/signed";

/** Called by cron on the server each night, with the CRON_SECRET as a bearer token. */
export async function POST(req: Request) {
  try {
    const secret = process.env.CRON_SECRET;
    const given = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    if (!secret || !safeEqual(given, secret)) throw ApiError.unauthorized("Not allowed");
    return Response.json(await sendDailySummaries());
  } catch (e) {
    return errorResponse(e);
  }
}
