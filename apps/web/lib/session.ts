/**
 * Who is signed in, as far as rendering is concerned.
 *
 * STUB. Real sign-in is KF-S1-IAM-001. Until then the role comes from a plain
 * cookie, and only when KF_WEB_STUB_AUTH=1 (set by `pnpm dev` and the E2E run).
 * Without the flag nobody has a role and every surface answers 404, so a build
 * deployed by accident fails closed.
 */
import { isRole, type Role } from './surfaces';

export const STUB_ROLE_COOKIE = 'kf_stub_role';

/** Stub-only: makes the page throw, so each error boundary can be exercised. */
export const STUB_FAIL_COOKIE = 'kf_stub_fail';

export const isStubAuthEnabled = (): boolean => process.env.KF_WEB_STUB_AUTH === '1';

interface CookieReader {
  get(name: string): { readonly value: string } | undefined;
}

export function roleFrom(cookies: CookieReader): Role | null {
  if (!isStubAuthEnabled()) return null;
  const value = cookies.get(STUB_ROLE_COOKIE)?.value;
  return isRole(value) ? value : null;
}
