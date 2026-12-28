/** Development-only role switch: `/stub-login?role=TEACHER`. See lib/session.ts. */
import { NextResponse, type NextRequest } from 'next/server';
import { STUB_ROLE_COOKIE, isStubAuthEnabled } from '@/lib/session';
import { homeFor, isRole } from '@/lib/surfaces';

export function GET(request: NextRequest): NextResponse {
  const role = request.nextUrl.searchParams.get('role') ?? undefined;
  if (!isStubAuthEnabled() || !isRole(role)) return new NextResponse(null, { status: 404 });
  // A relative Location keeps the host the browser used, behind any proxy.
  const response = new NextResponse(null, { status: 307, headers: { Location: homeFor(role) } });
  response.cookies.set(STUB_ROLE_COOKIE, role, { httpOnly: true, sameSite: 'lax', path: '/' });
  return response;
}
