/* tasker offline-first service worker */
const SHELL_CACHE = "tasker-shell-v1";
const API_CACHE = "tasker-api-v1";
const KNOWN_CACHES = new Set([SHELL_CACHE, API_CACHE]);

const APP_SHELL = [
  "/",
  "/index.html",
  "/favicon.svg",
  "/theme-init.js",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

const CACHEABLE_API_PREFIXES = [
  "/api/tasks",
  "/api/projects",
  "/api/spaces",
  "/api/statuses",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => !KNOWN_CACHES.has(name)).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "CLEAR_PRIVATE_DATA") {
    event.waitUntil(caches.delete(API_CACHE));
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return; // mutations require connectivity; no unsafe offline replay

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(navigationResponse(request));
    return;
  }

  if (url.pathname.startsWith("/api/")) {
    if (isCacheableApiRead(url)) event.respondWith(apiRead(request, event));
    return;
  }

  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/") || APP_SHELL.includes(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  if (url.pathname === "/favicon.svg" || url.pathname === "/theme-init.js" || url.pathname === "/manifest.webmanifest") {
    event.respondWith(cacheFirst(request));
  }
});

async function navigationResponse(request) {
  try {
    return await fetch(request);
  } catch {
    return (await caches.match("/index.html")) || (await caches.match("/")) || offlineResponse("Offline app shell isn't cached yet.");
  }
}

function isCacheableApiRead(url) {
  return CACHEABLE_API_PREFIXES.some((prefix) => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`));
}

async function apiRead(request, event) {
  const cache = await caches.open(API_CACHE);
  const cached = await cache.match(request);

  const update = fetch(request)
    .then(async (response) => {
      if (response.ok) await cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);

  event.waitUntil(update);

  // Offline-first: render cached data immediately + reconcile in background.
  if (cached) return cached;

  const fresh = await update;
  if (fresh) return fresh;
  if (cached) return cached; // defensive; cached was checked above
  return offlineResponse("You're offline and no cached data is available.", 503);
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(SHELL_CACHE);
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    return offlineResponse("Offline resource isn't cached.", 503);
  }
}

function offlineResponse(message, status = 503) {
  return new Response(JSON.stringify({ error: { code: "offline", message } }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
