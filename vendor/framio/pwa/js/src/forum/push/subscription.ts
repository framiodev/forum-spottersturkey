import app from 'flarum/forum/app';
import { getVapidPublicKey } from './utils';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function syncPushSubscription(registration: ServiceWorkerRegistration): Promise<void> {
  if (!app.session.user) return;

  const vapidKey = getVapidPublicKey();
  if (!vapidKey) return;

  const applicationServerKey = urlBase64ToUint8Array(vapidKey);
  let subscription = await registration.pushManager.getSubscription();

  if (!subscription) {
    try {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    } catch (err: any) {
      if (err && err.name === 'InvalidStateError') {
        const stale = await registration.pushManager.getSubscription();
        if (stale) await stale.unsubscribe();
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey,
        });
      } else {
        throw err;
      }
    }
  }

  await app.request({
    method: 'POST',
    url: `${app.forum.attribute<string>('apiUrl')}/push_subscriptions`,
    body: {
      data: {
        attributes: subscription.toJSON(),
      },
    },
  });
}
