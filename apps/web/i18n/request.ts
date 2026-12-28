import { DEFAULT_LOCALE, DEFAULT_TIME_ZONE, MESSAGES, isLocale } from '@kf/i18n';
import { getRequestConfig } from 'next-intl/server';
import { cookies } from 'next/headers';
import { LOCALE_COOKIE } from '@/lib/locale-cookie';

/**
 * The language comes from a cookie, not the URL: every page is behind sign-in,
 * so there is nothing for a search engine to index per language. Arabic is the
 * default whatever the browser asks for (Design §09).
 */
export default getRequestConfig(async ({ locale: requested }) => {
  // `getTranslations({ locale })` asks for one language whatever the cookie says.
  const wanted = requested ?? (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(wanted) ? wanted : DEFAULT_LOCALE;
  return { locale, messages: MESSAGES[locale], timeZone: DEFAULT_TIME_ZONE };
});
