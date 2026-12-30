const CACHE_PREFIX = 'time-soup-';
const CACHE_NAME = '__BUILD_CACHE_VERSION__';

const NETWORK_FIRST_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './fonts/fonts.css',
  './data/names.json',
  './js/app.js',
  './js/audio.js',
  './js/db.js',
  './js/engine.js',
  './js/i18n.js',
  './js/navigation.js',
  './js/rotation.js',
  './js/setup.js',
  './js/storage.js',
  './js/sync.js',
  './js/wakelock.js'
];

const STATIC_ASSETS = [
  './vendor/peerjs.min.js',
  './vendor/qrcode.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  __FONT_PRECACHE_LIST__
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(
        NETWORK_FIRST_URLS.map(async (url) => {
          const resp = await fetch(url, { cache: 'reload', credentials: 'same-origin' });
          if (resp.ok) await cache.put(url, resp);
        })
      );
      await cache.addAll(STATIC_ASSETS);
      await self.skipWaiting();
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      await Promise.all(
        keys
          .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })
  );
});

async function networkFirstWithTimeout(request, timeoutMs = 2000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Use request.url (string) so Firefox/Gecko never throws TypeError on mode:'navigate' Requests with custom init
    const resp = await fetch(request.url, {
      cache: 'no-cache',
      credentials: 'same-origin',
      signal: controller.signal
    });
    clearTimeout(timer);
    if (resp && resp.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request.url, resp.clone()).catch(() => {});
    }
    return resp;
  } catch {
    clearTimeout(timer);
    const cached =
      (await caches.match(request.url, { ignoreSearch: true })) ||
      (request.mode === 'navigate'
        ? (await caches.match('./index.html')) || (await caches.match('./'))
        : null);
    if (cached) return cached;
    return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isStatic =
    url.pathname.includes('/icons/') ||
    url.pathname.includes('/fonts/') ||
    url.pathname.includes('/vendor/');

  if (isStatic) {
    event.respondWith(
      caches.match(req.url).then((cached) => cached || fetch(req.url, { credentials: 'same-origin' }))
    );
    return;
  }

  event.respondWith(networkFirstWithTimeout(req, 2000));
});
