/* PWA service worker for the anniversary app.
 * Caches the app shell and Google Fonts so the saved home-screen app loads
 * reliably even on poor connections. All guest posts stay in browser storage.
 */
const CACHE_NAME = "aj-anniversary-v9";
const FONT_CACHE = "aj-anniversary-fonts-v1";
const APP_SHELL = [
  "./",
  "./index.html",
  "./admin.html",
  "./styles.css",
  "./admin.css",
  "./config.js",
  "./app.js",
  "./admin.js",
  "./manifest.webmanifest",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png"
];

function isFontAsset(url) {
  return url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.map((key) => (
        key === CACHE_NAME || key === FONT_CACHE
          ? Promise.resolve()
          : caches.delete(key)
      )))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Google Fonts: cache-first with network fallback.
  if (isFontAsset(url)) {
    event.respondWith(
      caches.open(FONT_CACHE).then((cache) =>
        cache.match(req).then((cached) => cached || fetch(req).then((res) => {
          if (res && res.status === 200) cache.put(req, res.clone()).catch(() => {});
          return res;
        }))
      )
    );
    return;
  }

  // Only handle same-origin app files.
  if (url.origin !== self.location.origin) return;

  // Navigation requests: network-first, fall back to cached page.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match("./index.html")))
    );
    return;
  }

  // Static assets: cache-first, then network.
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (!res || res.status !== 200) return res;
        const copy = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        return res;
      });
    })
  );
});
