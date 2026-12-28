export const LOCALE_COOKIE = 'kf_locale';
const ONE_YEAR_SECONDS = 31_536_000;

/** For `document.cookie`: the switch must work without a server round trip. */
export const localeCookie = (locale: string): string =>
  `${LOCALE_COOKIE}=${locale}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
