'use client';

import { useLocale } from 'next-intl';
import { useEffect } from 'react';
import { PAGE_CACHE } from '@/lib/offline/pages';

/** The worker empties the page cache while it activates, so wait until it is done. */
function activated(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (worker.state === 'activated') resolve();
    };
    worker.addEventListener('statechange', check);
    check();
  });
}

async function keepPages(pages: readonly string[]): Promise<void> {
  const { active } = await navigator.serviceWorker.ready;
  if (active) await activated(active);
  const cache = await caches.open(PAGE_CACHE);
  await Promise.all(
    pages.map(async (page) => {
      const response = await fetch(page);
      if (response.ok && !response.redirected) await cache.put(page, response);
    }),
  );
}

/** Registers the service worker and stores the surface's pages for offline use. */
export function ServiceWorkerSetup({ pages }: { pages: readonly string[] }) {
  // Pages are rendered in one language, so a switch stores them again.
  const locale = useLocale();
  const list = pages.join(' ');

  useEffect(() => {
    // `next dev` rebuilds files under fixed names, which a precache would freeze.
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    const store = () => {
      // Offline, the stored pages are already the best there is.
      keepPages(list.split(' ')).catch(() => undefined);
    };
    // Without a worker the app still works online.
    navigator.serviceWorker.register('/serwist/sw.js', { scope: '/' }).catch(() => undefined);
    store();
    navigator.serviceWorker.addEventListener('controllerchange', store);
    return () => navigator.serviceWorker.removeEventListener('controllerchange', store);
  }, [list, locale]);

  return null;
}
