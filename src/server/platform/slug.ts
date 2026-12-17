import { adminDb } from "@/server/db/client";

/** Paths that must never become a café slug (they'd shadow app routes or look official). */
export const RESERVED_SLUGS = new Set([
  "admin", "api", "app", "c", "t", "r", "login", "logout", "register", "dashboard", "kds", "pos", "www",
  "support", "help", "static", "assets", "cafeos", "status", "billing", "settings", "auth", "public",
]);

export function slugify(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return base.length >= 2 ? base : "cafe";
}

/** A unique, non-reserved slug derived from the café name (kaapi-katte, kaapi-katte-2, …). */
export async function uniqueSlug(name: string): Promise<string> {
  const base = RESERVED_SLUGS.has(slugify(name)) ? `${slugify(name)}-cafe` : slugify(name);
  for (let i = 1; i < 200; i++) {
    const candidate = i === 1 ? base : `${base}-${i}`;
    if (!(await adminDb.cafe.findUnique({ where: { slug: candidate }, select: { id: true } }))) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}
