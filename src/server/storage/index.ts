import { randomBytes } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * File storage behind a tiny interface. The default driver writes to local disk (`STORAGE_DIR`,
 * default ./.data/uploads) which is right for a single VPS; swap the body of these functions for
 * Cloudinary / S3 without touching callers. Keys look like `public/<id>.png` or `private/<id>.pdf`.
 * Private keys are only ever served through short-lived signed URLs.
 */
const ROOT = () => path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_DIR ?? ".data/uploads");

export type Visibility = "public" | "private";

export interface UploadRule {
  maxBytes: number;
  types: ReadonlyArray<"png" | "jpg" | "webp" | "pdf">;
}

export const UPLOAD_RULES = {
  logo: { maxBytes: 2 * 1024 * 1024, types: ["png", "jpg", "webp"] },
  cover: { maxBytes: 4 * 1024 * 1024, types: ["png", "jpg", "webp"] },
  item: { maxBytes: 3 * 1024 * 1024, types: ["png", "jpg", "webp"] },
  gallery: { maxBytes: 5 * 1024 * 1024, types: ["png", "jpg", "webp"] },
  upiqr: { maxBytes: 3 * 1024 * 1024, types: ["png", "jpg", "webp"] },
  document: { maxBytes: 5 * 1024 * 1024, types: ["pdf", "png", "jpg"] },
} as const satisfies Record<string, UploadRule>;

export type UploadKind = keyof typeof UPLOAD_RULES;

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", pdf: "application/pdf" };

/** Identify a file by its magic bytes — never trust the client-supplied name or Content-Type. */
export function sniffType(buf: Uint8Array): "png" | "jpg" | "webp" | "pdf" | null {
  const b = buf;
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return "webp";
  if (b.length > 5 && String.fromCharCode(...b.slice(0, 5)) === "%PDF-") return "pdf";
  return null;
}

export class UploadError extends Error {}

/** Validate and persist an upload. Returns the opaque storage key. */
export async function saveUpload(data: Buffer, kind: UploadKind): Promise<{ key: string; mimeType: string; sizeBytes: number }> {
  const rule: UploadRule = UPLOAD_RULES[kind];
  if (data.length === 0) throw new UploadError("The file is empty.");
  if (data.length > rule.maxBytes) throw new UploadError(`File too large (max ${Math.round(rule.maxBytes / 1024 / 1024)} MB).`);
  const type = sniffType(data);
  if (!type || !rule.types.includes(type)) throw new UploadError(`Unsupported file type. Allowed: ${rule.types.join(", ").toUpperCase()}.`);

  const visibility: Visibility = kind === "document" ? "private" : "public";
  const key = `${visibility}/${randomBytes(16).toString("hex")}.${type}`;
  const full = path.join(/*turbopackIgnore: true*/ ROOT(), key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, data);
  return { key, mimeType: MIME[type], sizeBytes: data.length };
}

const KEY_RE = /^(public|private)\/[a-f0-9]{32}\.(png|jpg|webp|pdf)$/;
export const isValidKey = (key: string) => KEY_RE.test(key);

export async function fileExists(key: string): Promise<boolean> {
  if (!isValidKey(key)) return false;
  return stat(path.join(/*turbopackIgnore: true*/ ROOT(), key)).then(() => true, () => false);
}

export async function readFileByKey(key: string): Promise<{ data: Buffer; mimeType: string } | null> {
  if (!isValidKey(key)) return null; // also blocks path traversal
  try {
    const data = await readFile(path.join(/*turbopackIgnore: true*/ ROOT(), key));
    return { data, mimeType: MIME[key.split(".").pop()!] };
  } catch {
    return null;
  }
}

/** Public image URL for a `public/…` key. */
export function publicUrl(key: string | null | undefined): string | null {
  return key && key.startsWith("public/") ? `/api/files/public/${encodeURIComponent(key.replace("public/", ""))}` : null;
}
