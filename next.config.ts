import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

// Lets phones on your Wi-Fi use the dev server when NEXT_PUBLIC_APP_URL is this PC's address.
const appHost = new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").hostname;

const nextConfig: NextConfig = {
  allowedDevOrigins: [appHost],
  // Native modules must not be bundled.
  serverExternalPackages: ["@node-rs/argon2", "pg"],
  poweredByHeader: false,
  // Lets the API test-suite run its own server beside the dev server without sharing build output.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Tailwind v4 via its Turbopack loader (see node_modules/next docs: getting-started/css).
  turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"] } } },
  // Self-contained build for the Docker image.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/sw.js", headers: [{ key: "Content-Type", value: "application/javascript; charset=utf-8" }, { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
    ];
  },
};

export default nextConfig;
