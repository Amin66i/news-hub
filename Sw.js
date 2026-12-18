const CACHE_NAME = 'my-feed-shell-v1';
const SHELL_ASSETS = [
  '/news-hub/',
  '/news-hub/index.html',
  '/news-hub/manifest.json',
  '/news-hub/icon-192.png',
  '/news-hub/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(SHELL_ASSETS.map((url) => cache.add(url)))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // فقط درخواست‌های GET را بررسی کن
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // هرگز در درخواست‌های خارجی (RSS، پروکسی‌ها، CoinGecko، Supabase، Gemini API و لوگوها) دخالت نکن
  if (url.origin !== self.location.origin) return;

  // درخواست‌های دارای cache-buster یا no-store را مستقیم از شبکه بگیر
  if (url.searchParams.has('_cb') || request.cache === 'no-store') return;

  // برای بارگذاری صفحه اصلی: Network-First (همیشه آخرین نسخه GitHub + پشتیبانی آفلاین)
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then((cached) => cached || caches.match('/news-hub/index.html'))
        )
    );
    return;
  }

  // برای فایل‌های استاتیک خود مخزن (آیکون‌ها و manifest): Stale-While-Revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});