/** Shared by the service worker and the page that fills its cache. */
export const PAGE_CACHE = 'kf-pages';
export const OFFLINE_PAGE = '/offline';

/** Surfaces that must open without a network. The console is online-only (Design §14). */
const OFFLINE_PATHS = /^\/(teacher|parent|gate|stub-offline)(\/|$)/;

export const worksOffline = (pathname: string): boolean => OFFLINE_PATHS.test(pathname);
