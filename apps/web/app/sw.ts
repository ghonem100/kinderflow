/**
 * The service worker (Blueprint §2). It serves two things without a network:
 * the build's static files, and the pages of the offline surfaces.
 *
 * It never stores an API response. Those carry children's data, and what may be
 * kept on a device is decided per query (`meta: { offline: true }`).
 */
import { NetworkFirst, Serwist, type PrecacheEntry } from 'serwist';
import { OFFLINE_PAGE, PAGE_CACHE, worksOffline } from '../lib/offline/pages';

// The app compiles against the DOM library, which has no worker scope.
declare const self: {
  readonly __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  addEventListener(
    type: 'activate',
    listener: (event: { waitUntil(work: Promise<unknown>): void }) => void,
  ): void;
};

/** After this long on a weak connection, the stored page is better than waiting. */
const NETWORK_TIMEOUT_S = 5;

// Stored pages point at the previous build's files, which are about to go.
self.addEventListener('activate', (event) => event.waitUntil(caches.delete(PAGE_CACHE)));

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
