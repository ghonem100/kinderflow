/**
 * Who is signed in, as far as rendering is concerned.
 *
 * The access token lives in memory and the refresh cookie is confined to
 * `/auth/refresh`, so neither reaches the server that renders a page. This
 * cookie does: the user's id and role codes, written from `/auth/me`. It picks
 * which shell to render and nothing else. Someone who edits it sees empty
 * pages, because the API authorizes every request on its own (RBAC §2.2).
 */
import { isRole, type Role } from './surfaces';

export const SESSION_COOKIE = 'kf_session';
/** The sliding life of a refresh token (SAD §5.1). */
const MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export interface SessionHint {
  readonly userId: string;
  readonly roles: readonly Role[];
}

interface CookieReader {
  get(name: string): { readonly value: string } | undefined;
}

export const encodeSession = ({ userId, roles }: SessionHint): string =>
  [userId, ...roles].join('.');

function decodeSession(value: string | undefined): SessionHint | null {
  const [userId, ...codes] = value?.split('.') ?? [];
  const roles = codes.filter(isRole);
  return userId && roles.length > 0 ? { userId, roles } : null;
}

export const sessionFrom = (cookies: CookieReader): SessionHint | null =>
  decodeSession(cookies.get(SESSION_COOKIE)?.value);

export function browserCookie(name: string): string | undefined {
  const pair = document.cookie.split('; ').find((entry) => entry.startsWith(`${name}=`));
  return pair?.slice(name.length + 1);
}

export const browserSession = (): SessionHint | null =>
  decodeSession(browserCookie(SESSION_COOKIE));

export function rememberSession(hint: SessionHint): void {
  const secure = window.location.protocol === 'https:' ? '; secure' : '';
  document.cookie = `${SESSION_COOKIE}=${encodeSession(hint)}; path=/; max-age=${MAX_AGE_SECONDS}; samesite=lax${secure}`;
}

export function forgetSession(): void {
  document.cookie = `${SESSION_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

/** Development pages (`/stub-*`) answer 404 without this flag. */
export const isStubAuthEnabled = (): boolean => process.env.KF_WEB_STUB_AUTH === '1';

/** Stub-only: makes the page throw, so each error boundary can be exercised. */
export const STUB_FAIL_COOKIE = 'kf_stub_fail';
