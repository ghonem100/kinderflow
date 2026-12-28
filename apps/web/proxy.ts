/**
 * Routes requests to the surface their role owns (Blueprint §2, Design §06).
 *
 * A path the role may not open is rewritten to a path that does not exist, so
 * the response is the ordinary 404 page with the ordinary 404 status. Nothing
 * distinguishes "not yours" from "not there".
 */
import { NextResponse, type NextRequest } from 'next/server';
import { roleFrom } from './lib/session';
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

  const role = roleFrom(request.cookies);
  const { pathname } = request.nextUrl;

  if (pathname === '/' && role) {
    return NextResponse.redirect(new URL(homeFor(role), request.url));
  }
  if (canOpen(role, pathname) === false) {
    return NextResponse.rewrite(new URL('/not-a-page', request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/', '/api/v1/:path*', '/(console|teacher|parent|gate|platform)/:path*'],
};
