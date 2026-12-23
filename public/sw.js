const CACHE_NAME = 'nu-pharmlab-v9';
const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/experiment_1_basic_separation_isolation_techniques_virtual_lab.html',
  '/experiment2_aspirin_virtual_lab.html',
  '/experiment3_acetanilide_virtual_lab.html',
  '/experiment4_ethanol_virtual_lab.html',
  '/experiment5_benzoic_acid_virtual_lab.html',
  '/experiment6_benzocaine_virtual_lab.html',
  '/experiment7_paracetamol_virtual_lab.html',
  '/lab-theme.css',
  '/lab-core.css',
  '/lab-core.js',
  '/account-client.js',
  '/manifest.json',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      const results = await Promise.allSettled(
        PRECACHE_ASSETS.map((url) => cache.add(url))
      );
      results.forEach((r, idx) => {
        if (r.status === 'rejected') {
          console.warn('[NU PharmLab SW] Precache failed:', PRECACHE_ASSETS[idx], r.reason);
        }
      });
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const deletedAny = keys.some((k) => k !== CACHE_NAME);
      await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
      await self.clients.claim();
      if (deletedAny) {
        const allClients = await self.clients.matchAll({ type: 'window' });
        allClients.forEach((client) => client.postMessage({ type: 'SW_UPDATED', cache: CACHE_NAME }));
      }
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for HTML pages so updates arrive immediately when online, offline fallback to cache
  if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname === '/') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(req).then((cached) => cached || caches.match('/index.html')))
    );
    return;
  }

  // Stale-while-revalidate for static assets
  event.respondWith(
    caches.match(req).then((cached) => {
      const fetchPromise = fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});
