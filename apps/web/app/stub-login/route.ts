/**
 * Development only: opens a role's screens without an API, as in
 * `/stub-login?role=TEACHER`. There is no session behind it, so once an API is
 * running the first request leads to the sign-in page.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, encodeSession, isStubAuthEnabled } from '@/lib/session';
import { homeFor, isRole } from '@/lib/surfaces';

const STUB_USER = '00000000-0000-7000-8000-000000000000';

export function GET(request: NextRequest): NextResponse {
  const role = request.nextUrl.searchParams.get('role') ?? undefined;
  if (!isStubAuthEnabled() || !isRole(role)) return new NextResponse(null, { status: 404 });
  // A relative Location keeps the host the browser used, behind any proxy.
  const response = new NextResponse(null, { status: 307, headers: { Location: homeFor([role]) } });
  // Readable by script, like the cookie that sign-in writes.
  response.cookies.set(SESSION_COOKIE, encodeSession({ userId: STUB_USER, roles: [role] }), {
    sameSite: 'lax',
    path: '/',
  });
  return response;
}
