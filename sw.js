/* myFeed Service Worker (iOS 16.4+ & Desktop Web Push) */
const APP_URL = 'https://amin66i.github.io/news-hub/';
const DEFAULT_ICON = 'https://amin66i.github.io/news-hub/icon.jpg';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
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