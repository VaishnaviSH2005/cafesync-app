/** Browser-side helper for calling our own JSON API. Throws ApiClientError with a message safe to show. */
export class ApiClientError extends Error {
  constructor(public status: number, message: string, public fields: Record<string, string[]> = {}) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, opts: { method?: string; json?: unknown; body?: FormData } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? (opts.json !== undefined || opts.body ? "POST" : "GET"),
    headers: opts.json !== undefined ? { "content-type": "application/json" } : undefined,
    body: opts.body ?? (opts.json !== undefined ? JSON.stringify(opts.json) : undefined),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error;
    const fields: Record<string, string[]> = e?.details?.fieldErrors ?? {};
    const first = Object.entries(fields)[0];
    const msg = e?.code === "validation" && first ? `${first[0]}: ${first[1][0]}` : (e?.message ?? "Something went wrong. Please try again.");
    throw new ApiClientError(res.status, msg, fields);
  }
  return data as T;
}

export async function uploadImage(kind: "logo" | "cover" | "item" | "gallery", file: File): Promise<string> {
  const body = new FormData();
  body.set("kind", kind);
  body.set("file", file);
  return (await api<{ key: string }>("/api/v1/uploads", { body })).key;
}

export const imageUrl = (key: string | null | undefined) => (key ? `/api/files/${key}` : null);
