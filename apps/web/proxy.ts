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

export function proxy(request: NextRequest): NextResponse {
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
  matcher: ['/', '/(console|teacher|parent|gate|platform)/:path*'],
};
