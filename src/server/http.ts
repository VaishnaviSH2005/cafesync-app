import { log } from "@/lib/log";
import { rateLimit } from "@/server/security/rate-limit";
import { ZodError } from "zod";
import { TenantContextError } from "@/server/db/context";
import { TenantViolationError } from "@/server/db/scope";

/** Error that maps cleanly to an HTTP response. Message is safe to show to clients. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string = "error",
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
  static badRequest(msg = "Bad request", details?: unknown) {
    return new ApiError(400, msg, "bad_request", details);
  }
  static unauthorized(msg = "Please sign in") {
    return new ApiError(401, msg, "unauthorized");
  }
  static forbidden(msg = "You don't have permission to do that") {
    return new ApiError(403, msg, "forbidden");
  }
  static notFound(msg = "Not found") {
    return new ApiError(404, msg, "not_found");
  }
  static conflict(msg = "Conflict") {
    return new ApiError(409, msg, "conflict");
  }
  static tooMany(retryAfterSec: number) {
    return new ApiError(429, "Too many requests, please slow down", "rate_limited", { retryAfterSec });
  }
}

export function errorResponse(err: unknown): Response {
  if (err instanceof ApiError) {
    const headers: HeadersInit = {};
    if (err.status === 429) {
      const r = (err.details as { retryAfterSec?: number } | undefined)?.retryAfterSec;
      if (r) headers["Retry-After"] = String(r);
    }
    return Response.json({ error: { code: err.code, message: err.message, details: err.details } }, { status: err.status, headers });
  }
  if (err instanceof ZodError) {
    return Response.json(
      { error: { code: "validation", message: "Please check the highlighted fields", details: err.flatten() } },
      { status: 422 },
    );
  }
  if (err instanceof TenantViolationError || err instanceof TenantContextError) {
    // A programming error, not a user error: log loudly, reveal nothing.
    log.error("tenancy.violation", err);
    return Response.json({ error: { code: "forbidden", message: "Forbidden" } }, { status: 403 });
  }
  log.error("request.unhandled", err);
  return Response.json({ error: { code: "internal", message: "Something went wrong" } }, { status: 500 });
}

/** Best-effort client IP (behind Nginx we trust x-forwarded-for's first hop). */
export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
}

/** Throw a 429 when `key` exceeds `limit` hits per `windowSec`. */
export function enforceRateLimit(key: string, limit: number, windowSec: number) {
  const r = rateLimit(key, limit, windowSec);
  if (!r.ok) throw ApiError.tooMany(r.retryAfterSec);
}

/** Reject cross-site form posts to cookie-authenticated or public mutation endpoints. */
export function assertSameOrigin(req: Request) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return;
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!host || new URL(origin).host !== host) throw ApiError.forbidden("Cross-origin request blocked");
}

/**
 * Wrapper for public (unauthenticated) endpoints: same-origin check, per-IP rate limit and
 * uniform error handling.
 */
export function publicRoute<A extends unknown[]>(
  opts: { name: string; limit: number; windowSec: number },
  handler: (req: import("next/server").NextRequest, ...rest: A) => Promise<Response>,
) {
  return async (req: import("next/server").NextRequest, ...rest: A): Promise<Response> => {
    try {
      assertSameOrigin(req);
      enforceRateLimit(`pub:${opts.name}:${clientIp(req)}`, opts.limit, opts.windowSec);
      return await handler(req, ...rest);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

/** Audit/actor info for a request made by an authenticated principal. */
export function actorFrom(principal: { userId: string; role: import("@/generated/prisma/enums").Role }, req: Request) {
  return {
    userId: principal.userId,
    role: principal.role,
    ip: clientIp(req) === "unknown" ? undefined : clientIp(req),
    userAgent: req.headers.get("user-agent") ?? undefined,
  };
}
