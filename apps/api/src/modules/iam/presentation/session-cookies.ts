/**
 * The two cookies of a session (API Contract §7).
 *
 *   kf_refresh  the refresh token. Script cannot read it, and it is sent to the
 *               refresh endpoint only.
 *   kf_csrf     readable by the web app, which repeats it in `X-CSRF-Token`. The
 *               value is derived from the session inside the signed refresh token, so
 *               a cookie planted by a sibling subdomain does not match.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

import type { CookieOptions, Request, Response } from 'express';

import { API_PREFIX } from '../../../shared-kernel/openapi/swagger.ts';
import type { SessionTokens } from '../application/session.service.ts';

export const REFRESH_COOKIE = 'kf_refresh';
export const CSRF_COOKIE = 'kf_csrf';
export const CSRF_HEADER = 'x-csrf-token';

const refreshOptions: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path: `/${API_PREFIX.replace(/^\//, '')}/auth/refresh`,
};
const csrfOptions: CookieOptions = { secure: true, sameSite: 'strict', path: '/' };

const csrfToken = (sessionId: string): string =>
  createHash('sha256').update(`kf-csrf:${sessionId}`).digest('hex');

export function setSessionCookies(res: Response, session: SessionTokens): void {
  const expires = session.refreshExpiresAt;
  res.cookie(REFRESH_COOKIE, session.refreshToken, { ...refreshOptions, expires });
  res.cookie(CSRF_COOKIE, csrfToken(session.sessionId), { ...csrfOptions, expires });
}

export function clearSessionCookies(res: Response): void {
  res.clearCookie(REFRESH_COOKIE, refreshOptions);
  res.clearCookie(CSRF_COOKIE, csrfOptions);
}

export function readRefreshCookie(req: Request): string | undefined {
  // The value is a JWT, so it needs no unquoting or decoding.
  const prefix = `${REFRESH_COOKIE}=`;
  return req.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}

export function csrfMatches(req: Request, sessionId: string): boolean {
  const sent = Buffer.from(req.get(CSRF_HEADER) ?? '');
  const expected = Buffer.from(csrfToken(sessionId));
  return sent.length === expected.length && timingSafeEqual(sent, expected);
}
