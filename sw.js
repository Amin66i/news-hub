/* myFeed Service Worker v36 — True SWR Instant Shell (Cross-Version Fallback) + Logo Cache + Web Push */
const CACHE_NAME = 'myfeed-v36-swr-instant-20270101';
const LOGO_CACHE_NAME = 'myfeed-v36-logos-20270101';
const APP_URL = 'https://myfeed.agency/';
const DEFAULT_ICON = 'https://myfeed.agency/icon.jpg';
const API_HOST = 'myfeed-api.aminmhr87.workers.dev';

async function pruneOldHtmlCaches() {
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys.map((key) => {
        if (key === CACHE_NAME || key === LOGO_CACHE_NAME) return null;
        return caches.delete(key);
      })
    );
  } catch (_e) {}
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  // v36: Claim clients immediately; defer deleting prior HTML caches until new HTML is cached
  // so cold-start immediately after deploy never hits an empty cache.
  event.waitUntil(self.clients.claim());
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

  // Cache-First for token/exchange logo images (immutable visual assets)
  const isImageAsset = request.destination === 'image' || /\.(?:png|jpe?g|webp|svg|ico)$/i.test(url.pathname);
  if (isImageAsset && url.origin === self.location.origin) {
    event.respondWith(
      caches.open(LOGO_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const fresh = await fetch(request);
        if (fresh && fresh.ok && (fresh.type === 'basic' || fresh.type === 'cors')) {
          cache.put(request, fresh.clone()).catch(() => {});
        }
        return fresh;
      }).catch(() => fetch(request))
    );
    return;
  }

  // Same-origin HTML navigation requests: True Stale-While-Revalidate (instant cached shell + silent background refresh)
  if (url.origin !== self.location.origin) return;
  const accept = request.headers.get('accept') || '';
  const isHtmlNav = request.mode === 'navigate' || accept.includes('text/html') || url.pathname.endsWith('/') || url.pathname.endsWith('.html');
  if (!isHtmlNav) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      let cached = (await cache.match(request)) || (await cache.match('./'));
      if (!cached) {
        // Cross-version fallback to previous HTML cache so cold-start right after deploy stays instant
        try {
          cached = (await caches.match(request)) || (await caches.match('./'));
        } catch (_e) {}
      }

      const networkPromise = fetch(request, { cache: 'no-store' })
        .then(async (networkResponse) => {
          if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
            await cache.put(request, networkResponse.clone()).catch(() => {});
            if (url.pathname === '/' || url.pathname.endsWith('/index.html')) {
              await cache.put('./', networkResponse.clone()).catch(() => {});
            }
            pruneOldHtmlCaches();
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