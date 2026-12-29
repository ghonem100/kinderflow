/** Shared by the service worker and the page: a worker has no cookies and no address of its own. */
import type { Locale } from '@kf/i18n';

const STORE = 'kf-push';
const LOCALE = '/push-locale';

export async function rememberLocale(locale: Locale): Promise<void> {
  if (!('caches' in globalThis)) return;
  await (await caches.open(STORE)).put(LOCALE, new Response(locale));
}

export async function readLocale(): Promise<Locale> {
  const stored = await (await caches.open(STORE)).match(LOCALE);
  return (await stored?.text()) === 'en' ? 'en' : 'ar';
}

/** The address a notification leads to. Anything outside the app becomes its first page. */
export function insideApp(url: unknown, origin: string): string {
  if (typeof url !== 'string' || !URL.canParse(url, origin)) return '/';
  const { origin: of, pathname, search } = new URL(url, origin);
  return of === origin ? pathname + search : '/';
}
