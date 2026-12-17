import { randomInt } from "node:crypto";

export const BASE = process.env.API_BASE ?? "http://localhost:3100";

/** Minimal cookie-jar HTTP client for exercising the real server like a browser would. */
export class Client {
  jar = new Map<string, string>();
  /** Unique source IP so per-IP rate limits never bleed between tests. */
  readonly ip = `10.${randomInt(1, 250)}.${randomInt(1, 250)}.${randomInt(1, 250)}`;

  async req(path: string, init: Omit<RequestInit, "headers"> & { json?: unknown; headers?: Record<string, string> } = {}) {
    const headers: Record<string, string> = { "x-forwarded-for": this.ip, ...(init.headers ?? {}) };
    if (this.jar.size) headers.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    let body = init.body;
    if (init.json !== undefined) { body = JSON.stringify(init.json); headers["content-type"] = "application/json"; }
    const res = await fetch(BASE + path, { ...init, body, headers, redirect: "manual" });
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(";");
      const i = pair.indexOf("=");
      const name = pair.slice(0, i), value = pair.slice(i + 1);
      const expired = attrs.some((a) => /^\s*max-age=0/i.test(a)) || attrs.some((a) => /^\s*expires=.*1970/i.test(a));
      if (expired || value === "") this.jar.delete(name); else this.jar.set(name, value);
    }
    return res;
  }

  get = (p: string, h?: Record<string, string>) => this.req(p, { headers: h });
  post = (p: string, json?: unknown, h?: Record<string, string>) => this.req(p, { method: "POST", json: json ?? {}, headers: h });
  put = (p: string, json: unknown) => this.req(p, { method: "PUT", json });

  /** Credentials sign-in through Auth.js. Returns true when a session cookie was issued. */
  async login(identifier: string, password: string): Promise<boolean> {
    const csrf = (await (await this.get("/api/auth/csrf")).json()).csrfToken as string;
    await this.req("/api/auth/callback/credentials", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrfToken: csrf, identifier, password, json: "true" }).toString(),
    });
    return this.jar.has("authjs.session-token");
  }

  me = async () => { const r = await this.get("/api/v1/me"); return { status: r.status, body: await r.json() }; };
  has = (cookie: string) => this.jar.has(cookie);
}

// ── Test data helpers ───────────────────────────────────────────────────────
export const uid = () => Math.random().toString(36).slice(2, 10);
export const randomMobile = () => `9${String(randomInt(0, 1_000_000_000)).padStart(9, "0")}`.replace(/^9[0-5]/, "98");

/** Smallest valid files (real magic bytes) for upload tests. */
export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
export const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

export function fileForm(kind: string, data: Buffer, name: string, type: string) {
  const f = new FormData();
  f.set("kind", kind);
  f.set("file", new Blob([new Uint8Array(data)], { type }), name);
  return f;
}
