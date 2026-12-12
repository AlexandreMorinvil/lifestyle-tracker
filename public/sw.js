// Offline app-shell Service Worker for PWA use (API requests always bypass cache).
// Written by `npm run sync-version`: the app version plus a hash of the SHELL_ASSETS files. Never edit it by hand;
// after changing or adding a client file, list it below and run the script (tests/unit/sw-assets.test.mjs checks).
const CACHE_NAME = 'lifestyle-assistant-shell-v2.0.0-0acb4a59';
const SHELL_ASSETS = [
  './',
  './index.html',
  './app.css',
  './manifest.webmanifest',
  './icon.svg',
  './js/theme-init.js',
  './js/app.js',
  './js/charts.js',
  './js/config.js',
  './js/api.js',
  './js/db.js',
  './js/sync.js',
  './js/reminders.js',
  './js/permissions.js',
  './shared/stats.js',
  './shared/activity.js',
  './shared/insights.js',
  './shared/assisted.js',
  './shared/reminders.js',
  './shared/permissions.js',
  './shared/types.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Network-first for HTML/JS/CSS so updates land promptly, falling back to cache offline
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(req, copy))
            .catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html'))),
  );
});
