/**
 * Structured logging: one JSON object per line, so `docker logs` can be searched and shipped.
 * To send errors to Sentry (or anything else), call `onError(reporter)` once from instrumentation.
 */
type Fields = Record<string, unknown>;
type Reporter = (event: string, error: unknown, fields: Fields) => void;

const globalForLog = globalThis as unknown as { __cafeosReporter?: Reporter };

export const onError = (reporter: Reporter) => { globalForLog.__cafeosReporter = reporter; };

const SECRET = /pass|secret|token|authorization|cookie|otp|code$/i;
const clean = (fields: Fields) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, SECRET.test(k) ? "[hidden]" : v]));

export function formatLine(level: "info" | "warn" | "error", event: string, fields: Fields = {}, error?: unknown): string {
  const err = error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : error === undefined ? undefined : { message: String(error) };
  return JSON.stringify({ time: new Date().toISOString(), level, event, ...clean(fields), ...(err ? { error: err } : {}) });
}

export const log = {
  info: (event: string, fields?: Fields) => console.log(formatLine("info", event, fields)),
  warn: (event: string, fields?: Fields) => console.warn(formatLine("warn", event, fields)),
  error: (event: string, error: unknown, fields: Fields = {}) => {
    console.error(formatLine("error", event, fields, error));
    try { globalForLog.__cafeosReporter?.(event, error, clean(fields)); } catch { /* reporting must never break a request */ }
  },
};
