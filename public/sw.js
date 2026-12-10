'use strict';

// Bump this whenever the app shell changes so installed apps pick it up.
const CACHE = 'matchday-v1';
const SHELL = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'data/highlights.json',
  'data/standings.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      // Add one by one: the data snapshots may not exist on the dev server.
      for (const url of SHELL) {
        try { await cache.add(url); } catch { /* start_url entry will still work */ }
      }
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // YouTube embeds/thumbs pass through

  const isData = url.pathname.includes('/data/');
  if (request.mode === 'navigate' || isData) {
    // Network first (fresh highlights/tables), cache as the offline fallback.
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok && !isData) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put('index.html', copy));
          } else if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(async () => {
          if (request.mode === 'navigate') {
            const shell = await caches.match('index.html', { ignoreSearch: true });
            return shell || Response.error();
          }
          return caches.match(request, { ignoreSearch: true });
        })
    );
    return;
  }

  // Static shell assets: cache first, refresh in the background.
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      const network = fetch(request).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
