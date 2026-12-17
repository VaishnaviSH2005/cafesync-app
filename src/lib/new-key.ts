/** A one-off id for retry-safe requests. `crypto.randomUUID` only exists on https and localhost. */
export const newKey = (prefix = "k") =>
  `${prefix}-${typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`}`;
