/* myFeed Service Worker v21 — Instant SWR HTML + Safe Opaque Logo Cache + Web Push (iOS 16.4+, Android, Desktop) */
const CACHE_NAME = 'myfeed-v21-swr-20270101';
const LOGO_CACHE = 'myfeed-logos-v1';
const MAX_LOGO_ENTRIES = 150;
const LOGO_CDN_HOSTS = new Set([
  'assets.coingecko.com',
  'coin-images.coingecko.com',
  'bin.bnbstatic.com',
  'assets.coincap.io'
]);
const APP_URL = 'https://myfeed.agency/';
const DEFAULT_ICON = 'https://amin66i.github.io/news-hub/icon.jpg';
const API_HOST = 'api.myfeed.agency';

function isLogoCdnRequest(url) {
  return Boolean(url && url.protocol === 'https:' && LOGO_CDN_HOSTS.has(url.hostname));
}

async function trimLogoCache(cache, maxEntries = MAX_LOGO_ENTRIES) {
  try {
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return 0;
    const excess = keys.length - maxEntries;
    let deleted = 0;
    for (let i = 0; i < excess; i++) {
      const ok = await cache.delete(keys[i]);
      if (ok) deleted++;
    }
    return deleted;
  } catch (_e) {
    return 0;
  }
}

async function fetchAndCacheLogo(requestUrl, cache) {
  const networkRes = await fetch(requestUrl, { mode: 'no-cors', credentials: 'omit' });
  if (networkRes && (networkRes.ok || networkRes.type === 'opaque')) {
    try {
      await cache.put(requestUrl, networkRes.clone());
      await trimLogoCache(cache, MAX_LOGO_ENTRIES);
    } catch (_e) {}
  }
  return networkRes;
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.map((key) => ((key !== CACHE_NAME && key !== LOGO_CACHE) ? caches.delete(key) : null))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!request || request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch (_e) {
    return;
  }

  // Never intercept or cache Worker API, any /api/ path, sw.js itself, or manifest.json
  if (url.hostname === API_HOST || url.pathname.includes('/api/')) return;
  if (url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/manifest.json')) return;

  // Dedicated Cache-First + background revalidate for trusted coin logo CDN hosts (opaque-safe for iOS Safari/PWA)
  if (isLogoCdnRequest(url)) {
    const cacheKey = url.toString();
    event.respondWith((async () => {
      try {
        const cache = await caches.open(LOGO_CACHE);
        const cached = await cache.match(cacheKey);
        if (cached) {
          event.waitUntil(fetchAndCacheLogo(cacheKey, cache).catch(() => {}));
          return cached;
        }
        return await fetchAndCacheLogo(cacheKey, cache);
      } catch (_e) {
        return fetch(request);
      }
    })());
    return;
  }

  // Only handle same-origin navigation / HTML document requests (Stale-While-Revalidate for instant Frame-1 launch)
  if (url.origin !== self.location.origin) return;
  const accept = request.headers.get('accept') || '';
  const isHtmlNav = request.mode === 'navigate' || accept.includes('text/html') || url.pathname.endsWith('/') || url.pathname.endsWith('.html');
  if (!isHtmlNav) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = (await cache.match(request)) || (url.pathname === '/' ? await cache.match('./') : undefined);

    const networkPromise = fetch(request, { cache: 'no-store' })
      .then((networkResponse) => {
        if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
          const responseClone = networkResponse.clone();
          cache.put(request, responseClone).catch(() => {});
        }
        return networkResponse;
      });

    if (cached) {
      // Return cached HTML immediately for instant Frame-1 paint, refresh cache in background for next launch
      event.waitUntil(networkPromise.catch(() => {}));
      return cached;
    }

    try {
      return await networkPromise;
    } catch (_err) {
      const rootCached = await cache.match('./');
      if (rootCached) return rootCached;
      return new Response('<!DOCTYPE html><html lang="fa" dir="rtl"><meta charset="utf-8"><title>myFeed</title><body style="font-family:sans-serif;text-align:center;padding:3rem"><h3>اتصال اینترنت برقرار نیست</h3><p>لطفاً پس از اتصال دوباره تلاش کنید.</p></body></html>', {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    }
  })());
});

self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json() || {};
    } catch (_e) {
      let fallbackText = '';
      try {
        fallbackText = event.data.text();
      } catch (_e2) {}
      payload = {
        title: 'myFeed',
        body: fallbackText || 'خبر مهم جدیدی منتشر شد.'
      };
    }
  }

  const title = String(payload.title || 'myFeed • خبر فوری بازار');
  const body = String(payload.body || 'یک خبر مهم کریپتو یا اقتصاد کلان منتشر شد.');
  function sanitizeNotificationUrl(rawUrl) {
    try {
      const u = new URL(String(rawUrl || ''), APP_URL);
      if (u.protocol !== 'https:') return APP_URL;
      return u.toString();
    } catch (_e) {
      return APP_URL;
    }
  }
  const targetUrl = sanitizeNotificationUrl(payload.url);
  const tag = String(payload.tag || ('myfeed-' + Date.now()));

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: payload.icon || DEFAULT_ICON,
      tag,
      data: { url: targetUrl }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification && event.notification.data && event.notification.data.url) || APP_URL;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      let safeTarget = APP_URL;
      try {
        const parsed = new URL(String(targetUrl || ''), APP_URL);
        if (parsed.protocol === 'https:') safeTarget = parsed.toString();
      } catch (_e) {}
      for (const client of windowClients) {
        if (client.url && client.url.startsWith(APP_URL) && 'focus' in client) {
          if (typeof client.navigate === 'function' && client.url !== safeTarget) {
            return client.navigate(safeTarget).then((navigated) => (navigated && 'focus' in navigated ? navigated.focus() : client.focus())).catch(() => client.focus());
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(safeTarget);
      }
      return undefined;
    })
  );
});