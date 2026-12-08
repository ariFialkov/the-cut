// Cache-first service worker so The Cut plays fully offline as a PWA.

const VERSION = 'the-cut-v13';

const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './lib/three.module.js',
  './src/main.js',
  './src/course.js',
  './src/physics.js',
  './src/swing.js',
  './src/golfer.js',
  './src/cart.js',
  './src/rollerz.js',
  './src/economy.js',
  './src/clubs.js',
  './src/ui.js',
  './src/sfx.js',
  './src/rng.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(VERSION)
      .then((c) => c.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first for our own files, cache as the fallback. The game talks
// to a live platform backend, so serving stale code from cache would be
// worse than a slow load; requests to other origins (the Rollerz SDK and
// its bridge) are never touched.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() =>
        caches
          .match(e.request, { ignoreSearch: true })
          .then((hit) => hit || caches.match('./index.html'))
      )
  );
});
