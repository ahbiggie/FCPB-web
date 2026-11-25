/**
 * Service Worker: Forecourt Minimal Offline Cache (PRD F15, D13)
 * Provides static asset caching and network-first navigation fallback.
 */

const CACHE_NAME = 'fcpb-forecourt-v3';
// Console output is off unless the worker is registered with ?debug=1 (device debugging only).
const DEBUG = new URL(self.location.href).searchParams.get('debug') === '1';
const STATIC_ASSETS = [
    '/css/style.css',
    '/offline.js',
    '/icons.svg',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            return Promise.all(
                // A missed asset is fetched from the network on first use instead;
                // install must not fail because one file was briefly unreachable.
                STATIC_ASSETS.map((asset) => cache.add(asset).catch((err) => {
                    if (DEBUG) {
                        console.warn('[sw] pre-cache failed', asset, err.message);
                    }
                }))
            );
        }).then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((name) => {
                    if (name !== CACHE_NAME) {
                        return caches.delete(name);
                    }
                    return null;
                })
            );
        }).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const request = event.request;

    // Never cache state-changing or non-GET requests (PRD D13)
    if (request.method !== 'GET') {
        return;
    }

    const url = new URL(request.url);

    // Bypass API or sync proxy endpoints
    if (url.pathname.startsWith('/api') || url.pathname === '/sync' || url.pathname === '/offline/sticker-cache') {
        return;
    }

    // Static assets: Cache-first with network fallback
    if (url.pathname.startsWith('/css/') || url.pathname.endsWith('.js') || url.pathname.endsWith('.svg')) {
        event.respondWith(
            caches.match(request).then((cachedResponse) => {
                if (cachedResponse) {
                    return cachedResponse;
                }
                return fetch(request).then((networkResponse) => {
                    if (networkResponse && networkResponse.status === 200) {
                        const responseToCache = networkResponse.clone();
                        caches.open(CACHE_NAME).then((cache) => {
                            cache.put(request, responseToCache);
                        });
                    }
                    return networkResponse;
                });
            })
        );
        return;
    }

    // Navigation / HTML pages: Network-first with cache fallback
    if (request.mode === 'navigate' || (request.headers.get('accept') && request.headers.get('accept').includes('text/html'))) {
        event.respondWith(
            fetch(request)
                .then((networkResponse) => {
                    if (networkResponse && networkResponse.status === 200) {
                        const copy = networkResponse.clone();
                        caches.open(CACHE_NAME).then((cache) => {
                            cache.put(request, copy);
                            if (url.pathname.startsWith('/lookup')) {
                                cache.put('/lookup', copy.clone());
                            }
                        });
                    }
                    return networkResponse;
                })
                .catch(() => {
                    return caches.match(request).then((cached) => {
                        if (cached) return cached;
                        return caches.match('/lookup').then((lookupCached) => {
                            if (lookupCached) return lookupCached;
                            return caches.match('/');
                        });
                    });
                })
        );
    }
});
