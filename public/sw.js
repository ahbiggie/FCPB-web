/**
 * Service Worker: Forecourt Offline Cache (PRD F15, D13; Fix v1.6.1)
 * Static assets use stale-while-revalidate; HTML navigations use network-first.
 */

const ASSET_VERSION = '__ASSET_VERSION__';
const CACHE_NAME = 'fcpb-__ASSET_VERSION__';
const SW_ORIGIN = new URL(self.location.href).origin;
// Console output is off unless registered with ?debug=1 (device debugging only).
const DEBUG = new URL(self.location.href).searchParams.get('debug') === '1';
const STATIC_ASSETS = [
  `/css/style.css?v=${ASSET_VERSION}`,
  `/offline.js?v=${ASSET_VERSION}`,
  `/icons.svg?v=${ASSET_VERSION}`,
];

function logWarn(tag, detail, err) {
  if (DEBUG) {
    console.warn(tag, detail, (err && err.message) || err);
  }
}

function isNoStoreResponse(response) {
  const cc = response && response.headers && typeof response.headers.get === 'function'
    ? (response.headers.get('cache-control') || '')
    : '';
  return /no-store/i.test(cc);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => Promise.all(
      // A missed asset is fetched on first use; install must not fail on a brief blip.
      STATIC_ASSETS.map((asset) => cache.add(asset).catch((err) => {
        logWarn('[sw] pre-cache failed', asset, err);
      }))
    )).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) => Promise.all(
      names.map((name) => (name !== CACHE_NAME ? caches.delete(name) : null))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== SW_ORIGIN) return;

  // Never intercept SW updates, API/sync proxies, or sensitive Super Admin / auth-challenge pages (D34).
  if (
    url.pathname === '/sw.js'
    || url.pathname === '/platform'
    || url.pathname.startsWith('/platform/')
    || url.pathname === '/login/otp'
    || url.pathname === '/change-password'
    || url.pathname.startsWith('/api')
    || url.pathname === '/sync'
    || url.pathname === '/offline/sticker-cache'
  ) {
    return;
  }

  // Static assets (CSS, JS, SVG sprite): stale-while-revalidate scoped to CACHE_NAME.
  if (url.pathname.startsWith('/css/') || url.pathname.endsWith('.js') || url.pathname.endsWith('.svg')) {
    const fetchAndCache = () => fetch(request).then((networkResponse) => {
      if (networkResponse && networkResponse.status === 200 && !isNoStoreResponse(networkResponse)) {
        const copy = networkResponse.clone();
        return caches.open(CACHE_NAME)
          .then((cache) => cache.put(request, copy))
          .catch((err) => { logWarn('[sw] cache put failed', url.pathname, err); })
          .then(() => networkResponse);
      }
      return networkResponse;
    });

    event.respondWith(
      caches.open(CACHE_NAME).then((cache) => cache.match(request)).then((cachedResponse) => {
        const updatePromise = fetchAndCache();
        if (cachedResponse) {
          event.waitUntil(updatePromise.catch((err) => {
            logWarn('[sw] revalidate failed', url.pathname, err);
          }));
          return cachedResponse;
        }
        return updatePromise;
      })
    );
    return;
  }

  // Navigation / HTML pages: network-first with cache fallback (never cache no-store).
  if (request.mode === 'navigate' || (request.headers.get('accept') && request.headers.get('accept').includes('text/html'))) {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200 && !isNoStoreResponse(networkResponse)) {
            const copy = networkResponse.clone();
            const write = caches.open(CACHE_NAME).then((cache) => {
              const ops = [cache.put(request, copy)];
              if (url.pathname.startsWith('/lookup')) {
                ops.push(cache.put('/lookup', copy.clone()));
              }
              return Promise.all(ops);
            }).catch((err) => {
              logWarn('[sw] nav cache failed', url.pathname, err);
            });
            event.waitUntil(write);
          }
          return networkResponse;
        })
        .catch(() => caches.open(CACHE_NAME).then((cache) => (
          cache.match(request).then((hit) => hit || cache.match('/lookup').then((l) => l || cache.match('/')))
        )))
    );
  }
});
