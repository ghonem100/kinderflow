import { canOpen, homeFor, type Role } from '../surfaces';

export const LOGIN_PATH = '/login';
export const FORGOT_PASSWORD_PATH = '/forgot-password';
/** Where to go after sign-in. */
export const NEXT_PARAM = 'next';

/** The sign-in page, set to come back to where the browser is now. */
export const loginHere = (): string =>
  `${LOGIN_PATH}?${new URLSearchParams({ [NEXT_PARAM]: window.location.pathname + window.location.search })}`;

/**
 * The page that was asked for when these roles may open it, else their home. A
 * link can carry any `next`, so one that leads to another site is ignored.
 */
export function destinationFor(roles: readonly Role[], next: string | null, origin: string) {
  if (next && URL.canParse(next, origin)) {
    const url = new URL(next, origin);
    if (url.origin === origin && canOpen(roles, url.pathname)) return url.pathname + url.search;
  }
  return homeFor(roles);
}
