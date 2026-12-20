/* myFeed Service Worker (iOS 16.4+ & Desktop Web Push) */
const APP_URL = 'https://amin66i.github.io/news-hub/';
const DEFAULT_ICON = './icon.jpg';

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
      payload = event.data.json();
    } catch (_e) {
      payload = { title: 'myFeed', body: event.data.text() || 'خبر مهم جدیدی منتشر شد.' };
    }
  }

  const title = payload.title || 'myFeed • خبر فوری بازار';
  const body = payload.body || 'یک خبر مهم کریپتو یا اقتصاد کلان منتشر شد.';
  const targetUrl = payload.url || APP_URL;
  const tag = payload.tag || 'myfeed-breaking';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: payload.icon || DEFAULT_ICON,
      badge: payload.badge || DEFAULT_ICON,
      tag,
      renotify: true,
      dir: 'rtl',
      lang: 'fa',
      data: { url: targetUrl }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification && event.notification.data && event.notification.data.url) || APP_URL;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url && client.url.startsWith(APP_URL) && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});