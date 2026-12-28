/* GreenRoute service worker - basic offline shell caching.
   Strategy:
   - On install: precache the app shell (HTML, CSS, JS, fonts, icons).
   - On fetch:
     • Network-first for API calls (/api/*) - always try the network,
       fall back to nothing (don't serve stale data for mutations).
     • Network-first for compiled JS/CSS so a new bundle is never shadowed
       by an old cache.
     • Stale-while-revalidate for other static assets (images, fonts).
     • Network-first with cache fallback for navigation (HTML) requests.
   - On activate: clean up old cache versions.
*/

const CACHE_VERSION = 'gr-v2';
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.json',
  '/favicon.ico',
  '/logo192.png',
  '/logo512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(APP_SHELL).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // Skip non-GET requests entirely - never cache mutations/uploads.
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // API calls → network only (no caching of user data or tile responses here).
  // Map tiles are already cached by the server-side tileCache; we don't double-cache.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/health')) {
    return;
  }

  // Navigation requests (HTML pages) → network-first, fall back to cached '/'.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          const copy = resp.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(req, copy)).catch(() => {});
          return resp;
        })
        .catch(() => caches.match(req).then((c) => c || caches.match('/index.html')))
    );
    return;
  }

  // Compiled scripts and styles → network-first so a deploy is never
  // shadowed by an older bundle; cache is the offline fallback.
  if (/\.(js|css)$/.test(url.pathname)) {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp && resp.status === 200) {
            const copy = resp.clone();
            caches.open(CACHE_VERSION).then((c) => c.put(req, copy)).catch(() => {});
          }
          return resp;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Static assets → stale-while-revalidate.
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((resp) => {
          // Only cache same-origin responses and successful ones.
          if (resp && resp.status === 200 && (url.origin === self.location.origin || resp.type === 'cors')) {
            const copy = resp.clone();
            caches.open(CACHE_VERSION).then((c) => c.put(req, copy)).catch(() => {});
          }
          return resp;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
