export {};

declare const self: ServiceWorkerGlobalScope;

const CACHE_NAME = 'fof-pwa-offline-v1';
const OFFLINE_URL = 'offline';

interface PushPayload {
  title: string;
  content?: string;
  icon?: string;
  badge?: string;
  link?: string;
  tag?: string;
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.add(OFFLINE_URL)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches
        .keys()
        .then((cacheNames) =>
          Promise.all(
            cacheNames
              .filter((cacheName) => cacheName.startsWith('fof-pwa-offline') && cacheName !== CACHE_NAME)
              .map((cacheName) => caches.delete(cacheName))
          )
        ),
    ])
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') {
    return;
  }

  event.respondWith(
    fetch(event.request).catch(async () => {
      const cache = await caches.open(CACHE_NAME);
      const offlineResponse = await cache.match(OFFLINE_URL);

      return (
        offlineResponse ??
        new Response('You are offline.', {
          status: 503,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
          },
        })
      );
    })
  );
});

self.addEventListener('push', (event) => {
  if (!event.data) {
    return;
  }

  event.waitUntil(
    (async () => {
      let payload: PushPayload;

      try {
        payload = event.data!.json() as PushPayload;
      } catch (error) {
        console.error('[fof-pwa] Invalid push payload:', error);
        return;
      }

      const options: NotificationOptions & { renotify?: boolean } = {
        body: payload.content,
        icon: payload.icon,
        badge: payload.badge,
        tag: payload.tag,
        renotify: Boolean(payload.tag),
        data: {
          link: payload.link,
        },
      };

      await self.registration.showNotification(payload.title || 'Yeni bildirim', options);
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const link = event.notification.data?.link;

  if (typeof link !== 'string' || !link) {
    return;
  }

  event.waitUntil(
    (async () => {
      const targetUrl = new URL(link, self.location.origin).href;
      const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });

      for (const client of clientList) {
        if ('focus' in client && client.url.startsWith(self.location.origin)) {
          await client.focus();
          if ('navigate' in client && client.url !== targetUrl) {
            await client.navigate(targetUrl);
          }
          return;
        }
      }

      await self.clients.openWindow(targetUrl);
    })()
  );
});
