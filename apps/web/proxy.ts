/**
 * Routes requests to the surface their role owns (Blueprint §2, Design §06).
 *
 * A path the role may not open is rewritten to a path that does not exist, so
 * the response is the ordinary 404 page with the ordinary 404 status. Nothing
 * distinguishes "not yours" from "not there". Signed out, every surface path
 * leads to sign-in and back.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { LOGIN_PATH, NEXT_PARAM } from './lib/auth/paths';
import { sessionFrom } from './lib/session';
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

export function proxy(request: NextRequest): NextResponse {
  if (request.nextUrl.pathname.startsWith('/api/v1/')) return forwardToApi(request);

  const roles = sessionFrom(request.cookies)?.roles ?? [];
  const { pathname, search } = request.nextUrl;

  if (roles.length === 0) {
    const login = new URL(LOGIN_PATH, request.url);
    // The same answer for every path, so it says nothing about which ones exist.
    if (pathname !== '/') login.searchParams.set(NEXT_PARAM, pathname + search);
    return NextResponse.redirect(login);
  }
  if (pathname === '/') return NextResponse.redirect(new URL(homeFor(roles), request.url));
  if (canOpen(roles, pathname) === false) {
    return NextResponse.rewrite(new URL('/not-a-page', request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/', '/api/v1/:path*', '/(console|teacher|parent|gate|platform)/:path*'],
};
