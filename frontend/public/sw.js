// Bonus: "PWA that works offline for the scorecard."
//
// Strategy:
// - App shell (the navigation request + built JS/CSS under /assets/):
//   cache-first with a background revalidate, so the app itself opens
//   instantly offline once it's been visited once.
// - GET /api/matches/:id (the full scorecard): network-first, and the
//   last successful response is cached — so if the network drops
//   mid-match, re-opening the match tab still shows the last scorecard
//   the device saw, clearly, instead of a blank error screen.
// - Everything else (auth, POST requests, WebSocket upgrades) is left
//   untouched — this worker never intercepts a write.

const SHELL_CACHE = 'krikbuzz-shell-v1';
const DATA_CACHE = 'krikbuzz-data-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(['/', '/manifest.json', '/pwa-icon.svg']).catch(() => {}))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => ![SHELL_CACHE, DATA_CACHE].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return; // never cache or intercept writes

  const url = new URL(request.url);

  // Scorecard data: network-first, fall back to the last cached copy.
  if (url.pathname.startsWith('/api/matches/')) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(DATA_CACHE).then((cache) => cache.put(request, copy));
          return res;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  if (url.pathname.startsWith('/api/')) return; // other API calls: pass straight through

  // App shell: cache-first, revalidate in the background.
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

self.addEventListener('push', (event) => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(
    self.registration.showNotification(data.title || 'Krikbuzz Live', {
      body: data.body || 'Match update!',
      icon: '/pwa-icon.svg',
      tag: 'krikbuzz-ball',
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      if (clients.length > 0) return clients[0].focus();
      return self.clients.openWindow('/');
    })
  );
});
