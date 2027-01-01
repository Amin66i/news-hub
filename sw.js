/* myFeed Service Worker v52 — Instant Swipe + Strict SWR HTML Shell + Persistent Logo (300 FIFO) & News Image (400 FIFO) Caches + Hardened Web Push */
const CACHE_NAME = 'myfeed-v52-instant-swipe-20270101';
const LOGO_CACHE_NAME = 'myfeed-logos-persistent-v1';
const LOGO_MAX_ENTRIES = 300;
const NEWS_IMG_CACHE_NAME = 'myfeed-news-img-persistent-v1';
const NEWS_IMG_MAX_ENTRIES = 400;
const APP_URL = 'https://myfeed.agency/';
const DEFAULT_ICON = 'https://myfeed.agency/icon.jpg';
const API_HOST = 'myfeed-api.aminmhr87.workers.dev';

const LOGO_HOST_RE = /(?:^|\.)(?:google\.com|gstatic\.com|t\.me|tradingview\.com|coincap\.io|coingecko\.com|dexscreener\.com|geckoterminal\.com)$/i;
const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|svg|ico|gif|avif)(?:$|\?)/i;

// Per-cache serialization map so concurrent writes never race inside trimCache()
const _trimLocks = new Map();

function isLogoRequest(url) {
  const host = url.hostname.toLowerCase();
  const path = url.pathname.toLowerCase();
  if (host === 'google.com' || host === 'www.google.com') {
    return path.startsWith('/s2/favicons');
  }
  if (host === 's3-symbol-logo.tradingview.com') return true;
  if (host === 'assets.coincap.io') return true;
  if (host === 'coin-images.coingecko.com' || host === 'assets.coingecko.com') return true;
  if (host === 'dd.dexscreener.com' || host.endsWith('.dexscreener.com')) return true;
  if (host.endsWith('.geckoterminal.com')) return true;
  if (host === 't.me' || host.endsWith('.t.me')) return true;
  if (LOGO_HOST_RE.test(host) && /logo|icon|favicon|avatar|coin|symbol/i.test(path)) return true;
  return false;
}

// #S2: Strict exact pathname match for /api/tg-img (never .includes())
function isTgProxiedImage(url) {
  return url.pathname === '/api/tg-img';
}

function sanitizeNotificationUrl(rawUrl, fallback = APP_URL) {
  try {
    const u = new URL(String(rawUrl || ''), APP_URL);
    if (u.protocol !== 'https:') return fallback;
    return u.toString();
  } catch (_e) {
    return fallback;
  }
}

// #S3: Serialized FIFO cache trim
function trimCache(cacheName, maxEntries) {
  const prev = _trimLocks.get(cacheName) || Promise.resolve();
  const next = prev.then(async () => {
    try {
      const cache = await caches.open(cacheName);
      const keys = await cache.keys();
      if (keys.length <= maxEntries) return;
      const excess = keys.length - maxEntries;
      for (let i = 0; i < excess; i++) {
        await cache.delete(keys[i]);
      }
    } catch (_e) {}
  });
  _trimLocks.set(cacheName, next.catch(() => {}));
  return next;
}

async function pruneOldHtmlCaches() {
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys.map((key) => {
        // Strictly preserve current shell cache and persistent logo/news image caches
        if (key === CACHE_NAME || key === LOGO_CACHE_NAME || key === NEWS_IMG_CACHE_NAME) return null;
        if (key.startsWith('myfeed-v')) return caches.delete(key);
        return null;
      })
    );
  } catch (_e) {}
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await pruneOldHtmlCaches();
    await self.clients.claim();
  })());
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

  // Allow strictly /api/tg-img to flow into persistent NEWS_IMG_CACHE_NAME; skip all other API paths
  const tgProxyImg = isTgProxiedImage(url);
  if (!tgProxyImg && (url.hostname === API_HOST || url.pathname.includes('/api/'))) return;
  if (url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/manifest.json')) return;

  const isImageAsset = request.destination === 'image' || IMAGE_EXT_RE.test(url.pathname) || tgProxyImg;

  // 1) Persistent Cache-First for ALL logos (300-entry serialized FIFO trim)
  if (isImageAsset && isLogoRequest(url)) {
    event.respondWith(
      caches.open(LOGO_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const fresh = await fetch(request);
        if (fresh && (fresh.ok || fresh.type === 'opaque')) {
          const putAndTrim = cache.put(request, fresh.clone())
            .then(() => trimCache(LOGO_CACHE_NAME, LOGO_MAX_ENTRIES))
            .catch(() => {});
          event.waitUntil(putAndTrim);
        }
        return fresh;
      }).catch(() => fetch(request))
    );
    return;
  }

  // 2) Persistent Cache-First for news photos & /api/tg-img (400-entry serialized FIFO trim)
  if (isImageAsset) {
    event.respondWith(
      caches.open(NEWS_IMG_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const fresh = await fetch(request);
        if (fresh && (fresh.ok || fresh.type === 'opaque')) {
          const putAndTrim = cache.put(request, fresh.clone())
            .then(() => trimCache(NEWS_IMG_CACHE_NAME, NEWS_IMG_MAX_ENTRIES))
            .catch(() => {});
          event.waitUntil(putAndTrim);
        }
        return fresh;
      }).catch(() => fetch(request))
    );
    return;
  }

  // 3) Same-origin HTML navigation requests: Strict same-version True SWR
  if (url.origin !== self.location.origin) return;
  const accept = request.headers.get('accept') || '';
  const isHtmlNav = request.mode === 'navigate' || accept.includes('text/html') || url.pathname.endsWith('/') || url.pathname.endsWith('.html');
  if (!isHtmlNav) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = (await cache.match(request)) || (await cache.match('./'));

      const networkPromise = fetch(request, { cache: 'no-store' })
        .then(async (networkResponse) => {
          if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
            await cache.put(request, networkResponse.clone()).catch(() => {});
            if (url.pathname === '/' || url.pathname.endsWith('/index.html')) {
              await cache.put('./', networkResponse.clone()).catch(() => {});
            }
            await pruneOldHtmlCaches();
          }
          return networkResponse;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkPromise);
        return cached;
      }

      const fresh = await networkPromise;
      if (fresh) return fresh;

      return new Response('<!DOCTYPE html><html lang="fa" dir="rtl"><meta charset="utf-8"><title>myFeed</title><body style="font-family:sans-serif;text-align:center;padding:3rem"><h3>اتصال اینترنت برقرار نیست</h3><p>لطفاً پس از اتصال دوباره تلاش کنید.</p></body></html>', {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    })
  );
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
  const targetUrl = sanitizeNotificationUrl(payload.url, APP_URL);
  // #S1: Validate payload.icon strictly via sanitizeNotificationUrl (fallback DEFAULT_ICON)
  const safeIcon = sanitizeNotificationUrl(payload.icon, DEFAULT_ICON);
  const tag = String(payload.tag || ('myfeed-' + Date.now()));

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: safeIcon,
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
      const safeTarget = sanitizeNotificationUrl(targetUrl, APP_URL);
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