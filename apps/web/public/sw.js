const CACHE_NAME = 'opplayer-shell-v6';
const STATIC_ASSETS = ['/manifest.webmanifest', '/icon-192x192.png', '/icon-512x512.png', '/favicon-32x32.png'];

self.addEventListener('install', (event) => {
  // Download silently in the background; never force skipWaiting() during active playback.
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => undefined),
  );
});

self.addEventListener('activate', (event) => {
  // Only delete outdated opplayer app-shell caches.
  // NEVER wipe IndexedDB, localStorage, or cookies (likes, playlists, profile, stats, downloads).
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('opplayer-shell-') && k !== CACHE_NAME)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  // Never intercept active audio streams, byte-range requests, API calls, or SEO files.
  if (request.destination === 'audio' || request.headers.has('range')) return;

  const url = new URL(request.url);
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/proxy/') ||
    url.pathname.startsWith('/search') ||
    url.pathname.startsWith('/recommendations') ||
    url.pathname.startsWith('/mix') ||
    url.pathname.startsWith('/stream') ||
    url.pathname.startsWith('/lyrics') ||
    url.pathname.startsWith('/rooms') ||
    url.pathname.startsWith('/analytics') ||
    url.pathname === '/robots.txt' ||
    url.pathname === '/sitemap.xml'
  ) {
    return;
  }

  // 1. NETWORK-FIRST for index.html / navigation requests so updates load cleanly with zero white screens.
  if (request.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('/index.html')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('/index.html').then((r) => r || Response.error())),
    );
    return;
  }

  // 2. CACHE-FIRST for hashed immutable static assets (/assets/*), icons, and fonts.
  const isImmutableAsset =
    url.pathname.startsWith('/assets/') ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.ico') ||
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.woff2') ||
    url.pathname.endsWith('.woff');

  if (isImmutableAsset) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response && response.ok && response.status === 200) {
              const copy = response.clone();
              void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
  }
});
