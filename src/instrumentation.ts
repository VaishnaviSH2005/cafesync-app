import type { Instrumentation } from "next";
import { log } from "@/lib/log";

export function register() {
  // Plug an error tracker in here, for example:
  //   onError((event, error, fields) => Sentry.captureException(error, { extra: { event, ...fields } }));
  log.info("server.start");
}

/** Errors thrown while rendering pages or running routes. Request headers are deliberately not logged. */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  // The visitor navigated away while the page was still streaming: nothing went wrong.
  if ((error as Error)?.message?.includes("destination stream errored")) return;
  // Table and receipt links carry secrets in the path.
  const path = request.path.replace(/\/(t|r|receipt)\/[^/?]+/, "/$1/[hidden]").replace(/\/api\/public\/tables\/[^/?]+/, "/api/public/tables/[hidden]");
  log.error("request.error", error, { path, method: request.method, route: context.routePath });
};
