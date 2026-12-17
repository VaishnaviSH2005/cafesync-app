/* CafeOS service worker: keeps the customer menu usable on a patchy connection.
   Nothing private is ever cached: no API data, no dashboard, no sign-in pages. */
const CACHE = "cafeos-v1";
const MAX_ENTRIES = 150;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const isAsset = (path) => path.startsWith("/_next/static/") || path.startsWith("/api/files/") || path.startsWith("/icons/");
const isGuestPage = (path) => path.startsWith("/t/") || path.startsWith("/c/");

async function store(request, response) {
  if (!response.ok || response.type !== "basic") return;
  const cache = await caches.open(CACHE);
  await cache.put(request, response);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES)).map((k) => cache.delete(k)));
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (isAsset(url.pathname)) {
    // Hashed build files and uploaded photos never change under the same URL.
    event.respondWith(
      caches.match(request).then((hit) => hit || fetch(request).then((res) => { event.waitUntil(store(request, res.clone())); return res; })),
    );
  } else if (request.mode === "navigate" && isGuestPage(url.pathname)) {
    // Fresh when online (prices and sold-out change); the last copy when offline.
    event.respondWith(
      fetch(request)
        .then((res) => { event.waitUntil(store(request, res.clone())); return res; })
        .catch(() => caches.match(request).then((hit) => hit || new Response("<h1>You're offline</h1><p>Reconnect and try again.</p>", { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }))),
    );
  }
});
