// Offline support: the first visit saves every file the app needs; later visits work with no connection.
// The Dex's big sprite sheets and cries (dex/sprites, dex/cries) aren't listed: they're saved as you open entries,
// or all at once from Dex > GAMES > Save all sprites and cries, by the fetch handler below.
// On blackbird, scripts/deploy.sh writes the version (from VERSION, the one place), the copy and the time
// into BUILD, so every deploy is a new cache and phones pick it up on their next online launch.
const BUILD = '__BUILD__';
const VERSION = 'shinykitt-' + BUILD;
// The Dex's sprite sheets and cries never change, so they live in a cache of their own that survives updates.
const ASSETS = 'shinykitt-dex-assets-1';
const isAsset = (url) => /\/dex\/(sprites|cries)\//.test(url.pathname);
const FILES = [
  './',
  'index.html',
  'style.css',
  'app.js',
  'worker.js',
  'manifest.webmanifest',
  'version.js',
  'engine/pf.js',
  'engine/pf.wasm',
  'dex.js',
  'dex-data.js',
  'dex-store.js',
  'dex-sync.js',
  'emerald.js',
  'em-rng.js',
  'em-data.js',
  'em-store.js',
  'em-sync.js',
  'em-worker.js',
  'phase-timer.js',
  'dex/species.json',
  'dex/icons.png',
  'fonts/vt323.woff2',
  'fonts/press-start-2p.woff2',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== ASSETS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache first (instant, works offline); refresh the cache in the background when online.
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/')) return; // the Dex marks and hunts on blackbird: always live, never cached
  if (isAsset(url)) {
    event.respondWith(caches.open(ASSETS).then(async (cache) => {
      const hit = await cache.match(event.request, { ignoreSearch: true });
      if (hit) return hit;
      try { const res = await fetch(event.request); if (res.ok) await cache.put(event.request, res.clone()); return res; }
      catch { return new Response('Offline and not saved yet', { status: 503 }); }
    }));
    return;
  }
  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const hit = await cache.match(event.request, { ignoreSearch: true });
      const refresh = fetch(event.request)
        .then((res) => { if (res.ok) cache.put(event.request, res.clone()); return res; })
        .catch(() => null);
      return hit || (await refresh) || new Response('Offline and not cached yet', { status: 503 });
    })
  );
});
