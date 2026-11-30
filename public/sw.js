// Service worker PSBees: офлайн-режим для PWA (установка на Android-планшеты).
//
// Стратегии кэширования:
//   навигация (HTML)  — network-first с откатом на кэш: свежая версия страницы,
//                       а без сети открывается последняя загруженная оболочка;
//   статика (js/css, шрифты, картинки, манифест) — stale-while-revalidate:
//                       мгновенно из кэша, фоновое обновление на следующий раз;
//   API и прочее      — мимо кэша (только сеть), чтобы данные не «застревали».
//
// Кэш статики заполняется на лету при первой загрузке, ядро оболочки — при
// установке. Обновления SW применяются автоматически при следующем открытии.

const CACHE = 'psbees-shell-v1';
const CORE = [
  '/',
  '/manifest.webmanifest',
  '/favicon.png',
  '/logo.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache: 'reload' — кладём свежие копии, а не из HTTP-кэша браузера
    await cache.addAll(CORE.map((u) => new Request(u, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const STATIC_DEST = new Set(['style', 'script', 'image', 'font', 'worker', 'manifest', 'audio', 'video']);

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // документы: network-first
  if (req.mode === 'navigate' || req.destination === 'document') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok) {
          const cache = await caches.open(CACHE);
          cache.put(req, fresh.clone());
        }
        return fresh;
      } catch {
        return (await caches.match(req)) || (await caches.match('/')) || Response.error();
      }
    })());
    return;
  }

  if (!STATIC_DEST.has(req.destination)) return; // API и прочее — без кэша

  // stale-while-revalidate
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    const refresh = fetch(req).then((res) => {
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    }).catch(() => undefined);
    return hit || (await refresh) || Response.error();
  })());
});
