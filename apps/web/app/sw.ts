/**
 * The service worker (Blueprint §2). It serves two things without a network:
 * the build's static files, and the pages of the offline surfaces. It also shows
 * the push notifications.
 *
 * It never stores an API response. Those carry children's data, and what may be
 * kept on a device is decided per query (`meta: { offline: true }`).
 */
import { pushText } from '@kf/i18n/push';
import { NetworkFirst, Serwist, type PrecacheEntry } from 'serwist';
import { OFFLINE_PAGE, PAGE_CACHE, worksOffline } from '../lib/offline/pages';
import { insideApp, readLocale } from '../lib/push/worker';

// The app compiles against the DOM library, which has no worker scope.
interface Later {
  waitUntil(work: Promise<unknown>): void;
}
interface PageClient {
  focus(): Promise<PageClient>;
  navigate(url: string): Promise<PageClient | null>;
}
declare const self: {
  readonly location: Location;
  readonly registration: ServiceWorkerRegistration;
  readonly clients: {
    matchAll(options: { type: 'window' }): Promise<PageClient[]>;
    openWindow(url: string): Promise<PageClient | null>;
  };
  readonly __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  addEventListener(type: 'activate', listener: (event: Later) => void): void;
  addEventListener(
    type: 'push',
    listener: (event: Later & { readonly data: { json(): unknown } | null }) => void,
  ): void;
  addEventListener(
    type: 'notificationclick',
    listener: (event: Later & { readonly notification: Notification }) => void,
  ): void;
};

/** After this long on a weak connection, the stored page is better than waiting. */
const NETWORK_TIMEOUT_S = 5;

// Stored pages point at the previous build's files, which are about to go.
self.addEventListener('activate', (event) => event.waitUntil(caches.delete(PAGE_CACHE)));

self.addEventListener('push', (event) => {
  const { type, url } = (event.data?.json() ?? {}) as { type?: unknown; url?: unknown };
  const show = async () => {
    const locale = await readLocale();
    await self.registration.showNotification('KinderFlow', {
      body: pushText(type, locale),
      lang: locale,
      dir: locale === 'ar' ? 'rtl' : 'ltr',
      icon: '/icons/192',
      data: insideApp(url, self.location.origin),
    });
  };
  event.waitUntil(show());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data as string;
  const open = async () => {
    const [page] = await self.clients.matchAll({ type: 'window' });
    // A page that this worker does not control yet cannot be moved.
    const moved = await page?.navigate(url).catch(() => null);
    return moved ? moved.focus() : self.clients.openWindow(url);
  };
  event.waitUntil(open());
});

new Serwist({
  precacheEntries: self.__SW_MANIFEST ?? [],
  skipWaiting: true,
  clientsClaim: true,
  runtimeCaching: [
    {
      matcher: ({ request, sameOrigin, url }) =>
        sameOrigin && request.mode === 'navigate' && worksOffline(url.pathname),
      handler: new NetworkFirst({
        cacheName: PAGE_CACHE,
        networkTimeoutSeconds: NETWORK_TIMEOUT_S,
        // Next.js varies on headers that differ between a fetch and a navigation.
        matchOptions: { ignoreVary: true },
        plugins: [
          {
            // A page this user may no longer open must not come back offline.
            cacheWillUpdate: async ({ request, response }) => {
              if (response.status === 200) return response;
              // `opaqueredirect`: signed out, so the page now leads to sign-in.
              if (response.status === 404 || response.type === 'opaqueredirect') {
                await (await caches.open(PAGE_CACHE)).delete(request, { ignoreVary: true });
              }
              return null;
            },
          },
        ],
      }),
    },
  ],
  fallbacks: {
    entries: [{ url: OFFLINE_PAGE, matcher: ({ request }) => request.mode === 'navigate' }],
  },
}).addEventListeners();
