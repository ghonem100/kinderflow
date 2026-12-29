/** This browser's push subscription. The API's side of it is in `components/notifications`. */

export const canPush = (): boolean =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** The console has no worker of its own until push needs one. */
const worker = async (): Promise<ServiceWorkerRegistration> => {
  await navigator.serviceWorker.register('/serwist/sw.js', { scope: '/' });
  return navigator.serviceWorker.ready;
};

export async function currentPush(): Promise<PushSubscription | null> {
  if (!canPush()) return null;
  const registration = await navigator.serviceWorker.getRegistration('/');
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** Asks the person, so call it from a click. Null when they refuse. */
export async function startPush(publicKey: string): Promise<PushSubscription | null> {
  if ((await Notification.requestPermission()) !== 'granted') return null;
  const { pushManager } = await worker();
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
}

/** Without its subscription the browser refuses every push, whatever the API still holds. */
export async function stopPush(): Promise<void> {
  try {
    await (await currentPush())?.unsubscribe();
  } catch {
    // Signing out goes on.
  }
}
