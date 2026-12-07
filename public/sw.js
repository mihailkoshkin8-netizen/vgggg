/* Service worker: app shell cache. Network-first for code so OTA/server fixes apply. */
const CACHE = 'golda-shell-v1.3.0';

const CORE = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/base.css',
  'css/screens.css',
  'css/game.css',
  'css/shop.css',
  'css/casino.css',
  'css/admin.css',
  'css/overlays.css',
  'js/vendor/three-loader.js',
  'js/core/runtime.js',
  'js/main.js',
  'js/core/config.js',
  'js/core/utils.js',
  'js/core/bus.js',
  'js/core/hooks.js',
  'js/core/app.js',
  'js/core/state.js',
  'js/net/api.js',
  'js/net/connection.js',
  'js/net/sync.js',
  'js/net/updates.js',
  'js/game/player.js',
  'js/game/world.js',
  'js/game/obstacles.js',
  'js/game/abilities.js',
  'js/game/game.js',
  'js/ui/hud.js',
  'js/ui/screens.js',
  'js/ui/shop.js',
  'js/ui/casino.js',
  'js/ui/admin.js',
  'js/ui/ability.js',
  'js/ui/leaderboard.js',
  'js/ui/music.js',
  'js/ui/event-icons.js',
  'js/ui/notifications.js',
  'js/ui/fatal.js',
  'js/ui/gold-icon.js',
  'js/ui/password.js',
  'assets/golda.png',
  'assets/golda@512.png',
  'assets/icon-192.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(CORE.map(async (file) => {
      try { await cache.add(new Request(file, { cache: 'reload' })); } catch { /* optional file */ }
    }));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/updates/')) return;
  if (url.pathname === '/vendor/three.min.js') return;
  // Музыка идёт напрямую с сервера (с поддержкой перемотки), в кеш приложения не кладём.
  if (url.pathname.includes('/assets/songs/')) return;
  if (request.headers.has('range')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        const cache = await caches.open(CACHE);
        cache.put('index.html', fresh.clone()).catch(() => {});
        return fresh;
      } catch {
        const cache = await caches.open(CACHE);
        return (await cache.match('index.html')) || (await cache.match('./')) || Response.error();
      }
    })());
    return;
  }

  const isImage = /\.(png|jpe?g|webp|svg|ico)$/i.test(url.pathname);
  if (isImage) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      const fresh = await fetch(request);
      const cache = await caches.open(CACHE);
      cache.put(request, fresh.clone()).catch(() => {});
      return fresh;
    })());
    return;
  }

  event.respondWith((async () => {
    try {
      const fresh = await fetch(request);
      const cache = await caches.open(CACHE);
      cache.put(request, fresh.clone()).catch(() => {});
      return fresh;
    } catch {
      return (await caches.match(request)) || Response.error();
    }
  })());
});
