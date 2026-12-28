/** Builds and serves the service worker at `/serwist/sw.js`. */
import { createSerwistRoute } from '@serwist/turbopack';
import { OFFLINE_PAGE } from '@/lib/offline/pages';

export const { dynamic, dynamicParams, revalidate, generateStaticParams, GET } = createSerwistRoute(
  {
    swSrc: 'app/sw.ts',
    useNativeEsbuild: true,
    // Fonts are not in the default pattern, and Arabic text needs them offline.
    globPatterns: ['.next/static/**/*.{js,css,woff2}'],
    additionalPrecacheEntries: [{ url: OFFLINE_PAGE, revision: crypto.randomUUID() }],
  },
);
