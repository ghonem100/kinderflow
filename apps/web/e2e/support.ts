import AxeBuilder from '@axe-core/playwright';
import { expect, type BrowserContext, type Page } from '@playwright/test';
import { PAGE_CACHE } from '../lib/offline/pages';
import { SESSION_COOKIE, encodeSession } from '../lib/session';
import type { Role } from '../lib/surfaces';

export const USER_ID = '0198f2c4-7d1e-7abc-8def-0000000000aa';
export const TENANT = {
  id: '0198f2c4-7d1e-7abc-8def-0000000000bb',
  slug: 'sunrise',
  name: { ar: 'حضانة الشروق', en: 'Sunrise Nursery' },
};
export const EMAIL = 'mona@example.com';

export const BRANCH_ID = '0198f2c4-7d1e-7abc-8def-0000000000b1';

/** Whoever stands at a door or in a classroom works in one place. */
const grantOf = (role: Role) => ({
  role,
  scope: { RECEPTIONIST: 'branch', TEACHER: 'classroom' }[role as string] ?? 'tenant',
  branch_id: role === 'RECEPTIONIST' ? BRANCH_ID : null,
  classroom_id: null,
});

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
let issued = 0;

/** Shaped like the API's token. The browser reads `sub` and checks nothing else. */
export const accessToken = (sub = USER_ID): string =>
  `${base64url({ alg: 'RS256' })}.${base64url({ sub, n: (issued += 1) })}.signature`;

export const problem = (status: number, code: string) => ({
  status,
  contentType: 'application/problem+json',
  json: { type: 'about:blank', title: code, status, code, trace_id: 'trace-from-server' },
});

/** A stand-in for the auth endpoints. Tests change its fields to move the session along. */
export interface FakeAuth {
  roles: readonly Role[];
  userId: string;
  /** Whether the refresh cookie would still be good. */
  alive: boolean;
  /** Calls so far, by the last part of the path. */
  readonly calls: Record<'login' | 'refresh' | 'logout' | 'me', number>;
}

export async function fakeAuth(context: BrowserContext, roles: readonly Role[]): Promise<FakeAuth> {
  const auth: FakeAuth = {
    roles,
    userId: USER_ID,
    alive: false,
    calls: { login: 0, refresh: 0, logout: 0, me: 0 },
  };
  const granted = () => ({
    json: {
      data: { access_token: accessToken(auth.userId), token_type: 'Bearer', expires_in: 900 },
    },
  });
  await context.route('**/api/v1/auth/*', (route) => {
    const call = new URL(route.request().url()).pathname
      .split('/')
      .at(-1) as keyof FakeAuth['calls'];
    auth.calls[call] += 1;
    switch (call) {
      case 'login': {
        const { password } = route.request().postDataJSON() as { password: string };
        if (password !== PASSWORD) return route.fulfill(problem(401, 'AUTH_INVALID_CREDENTIALS'));
        auth.alive = true;
        return route.fulfill(granted());
      }
      case 'refresh':
        return route.fulfill(auth.alive ? granted() : problem(401, 'AUTH_REQUIRED'));
      case 'logout':
        auth.alive = false;
        return route.fulfill({ status: 204 });
      case 'me':
        return route.fulfill({
          json: {
            data: {
              id: auth.userId,
              email: EMAIL,
              tenant_id: TENANT.id,
              tenant: TENANT,
              display_name: 'منى سالم',
              roles: auth.roles.map(grantOf),
            },
          },
        });
    }
  });
  return auth;
}

export const PASSWORD = 'a long enough password';

/** Starts the test already signed in. */
export async function signIn(context: BrowserContext, ...roles: Role[]): Promise<FakeAuth> {
  await context.addInitScript(() => {
    addEventListener('securitypolicyviolation', ({ effectiveDirective, blockedURI }) => {
      sessionStorage.setItem('kf-blocked', `${effectiveDirective} ${blockedURI}`);
    });
  });
  const auth = await fakeAuth(context, roles);
  auth.alive = true;
  await context.addCookies([
    {
      name: SESSION_COOKIE,
      value: encodeSession({ userId: USER_ID, roles }),
      domain: 'localhost',
      path: '/',
      // Like the real one, it outlives the browser window.
      expires: Date.now() / 1_000 + 86_400,
    },
  ]);
  return auth;
}

/** Design §13: no axe violations at WCAG 2.1 AA. */
export async function expectAccessible(page: Page): Promise<void> {
  // Every screen passes here, so a policy that blocks something of ours is seen here too.
  expect(await page.evaluate(() => sessionStorage.getItem('kf-blocked'))).toBeNull();
  // Next.js swaps the title element during a refresh; let it settle first.
  await expect(page).toHaveTitle(/./);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.html)])).toEqual([]);
}

/** Waits until the worker controls the page and has stored `path`. */
export async function readyForOffline(page: Page, path: string): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        async ([cache, url]) =>
          Boolean(navigator.serviceWorker.controller) &&
          Boolean(await caches.match(url, { cacheName: cache, ignoreVary: true })),
        [PAGE_CACHE, path] as const,
      ),
    )
    .toBe(true);
}

/** What `/platform/health` answers. Its page stands in for any page with one call. */
export const health = (services: Readonly<Record<string, boolean>>) => ({
  json: {
    data: {
      as_of: '2026-12-20T08:00:00Z',
      services: Object.entries(services).map(([name, up]) => ({ name, up })),
      queues: [],
      tenants: [],
    },
    meta: { limit: 25, next_cursor: null },
  },
});
