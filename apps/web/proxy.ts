/**
 * Routes requests to the surface their role owns (Blueprint §2, Design §06).
 *
 * A path the role may not open is rewritten to a path that does not exist, so
 * the response is the ordinary 404 page with the ordinary 404 status. Nothing
 * distinguishes "not yours" from "not there". Signed out, every surface path
 * leads to sign-in and back.
 *
 * It also gives every page its security headers, with a nonce of its own.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { LOGIN_PATH, NEXT_PARAM } from './lib/auth/paths';
import { sessionFrom } from './lib/session';
import { contentSecurityPolicy, SECURITY_HEADERS } from './lib/security-headers';
import { canOpen, homeFor } from './lib/surfaces';

/**
 * The browser calls the API on this origin, so the refresh cookie is
 * first-party and CORS never applies. Read per request, not at build time: one
 * image serves every environment.
 */
function forwardToApi({ nextUrl }: NextRequest): NextResponse {
  const target = process.env.KF_API_URL ?? 'http://localhost:3000';
  return NextResponse.rewrite(new URL(nextUrl.pathname + nextUrl.search, target));
}

const SURFACE = /^\/(?:$|(?:console|teacher|parent|gate|platform)(?:\/|$))/;

/** `next` continues with these request headers, from which Next takes the nonce for its scripts. */
function answer(request: NextRequest, headers: Headers): NextResponse {
  const next = () => NextResponse.next({ request: { headers } });
  const { pathname, search } = request.nextUrl;
  if (!SURFACE.test(pathname)) return next();

  const roles = sessionFrom(request.cookies)?.roles ?? [];
  if (roles.length === 0) {
    const login = new URL(LOGIN_PATH, request.url);
    // The same answer for every path, so it says nothing about which ones exist.
    if (pathname !== '/') login.searchParams.set(NEXT_PARAM, pathname + search);
    return NextResponse.redirect(login);
  }
  if (pathname === '/') return NextResponse.redirect(new URL(homeFor(roles), request.url));
  if (canOpen(roles, pathname) === false) {
    return NextResponse.rewrite(new URL('/not-a-page', request.url), { request: { headers } });
  }
  return next();
}

export function proxy(request: NextRequest): NextResponse {
  // The API sends headers of its own.
  if (request.nextUrl.pathname.startsWith('/api/v1/')) return forwardToApi(request);

  const nonce = btoa(crypto.randomUUID());
  const development = process.env.NODE_ENV === 'development';
  const mediaOrigin =
    process.env.KF_MEDIA_ORIGIN || (development ? 'http://localhost:9000' : undefined);
  const policy = contentSecurityPolicy({ nonce, mediaOrigin, development });
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', policy);

  const response = answer(request, headers);
  response.headers.set('Content-Security-Policy', policy);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
  return response;
}

export const config = {
  // All but the files of the build, which are scripts, styles and fonts without data.
  matcher: ['/((?!_next/).*)'],
};
