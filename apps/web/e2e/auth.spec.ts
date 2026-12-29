/** KF-S1-FE-CON-001 acceptance: sign-in, navigation by role, expiry and sign-out. */
import { expect, test, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { PAGE_CACHE } from '../lib/offline/pages';
import { SESSION_COOKIE } from '../lib/session';
import type { Role } from '../lib/surfaces';
import {
  EMAIL,
  PASSWORD,
  TENANT,
  expectAccessible,
  fakeAuth,
  problem,
  signIn,
  health,
} from './support';

const READY = '**/api/v1/platform/health';

async function submitLogin(page: Page, password = PASSWORD): Promise<void> {
  await page.getByLabel('البريد الإلكتروني').fill(EMAIL);
  await page.getByLabel('كلمة المرور', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'دخول' }).click();
}

for (const [role, asked, landed] of [
  // Acceptance 1: a teacher at the console URL goes to the teacher surface.
  ['TEACHER', '/console', '/teacher'],
  ['OWNER', '/console/staff', '/console/staff'],
  ['OWNER', '/', '/console'],
  ['SUPER_ADMIN', '/console', '/platform'],
] as const) {
  test(`${role} asks for ${asked}, signs in and lands on ${landed}`, async ({ page, context }) => {
    await fakeAuth(context, [role]);
    await page.goto(asked);
    await expect(page).toHaveURL(/\/login/);
    await submitLogin(page);
    await expect(page).toHaveURL(landed);
    await expect(page.locator('main h1')).toBeVisible();
  });
}

for (const next of ['https://evil.test/console', '//evil.test/console', '/\\evil.test/console']) {
  test(`sign-in does not follow ${next}`, async ({ page, context }) => {
    await fakeAuth(context, ['OWNER']);
    await page.goto(`/login?${new URLSearchParams({ next })}`);
    await submitLogin(page);
    await expect(page).toHaveURL('/console');
  });
}

/** Acceptance 2: Design §06, row by row, in order. */
const NAVIGATION: readonly (readonly [Role, string, readonly string[]])[] = [
  [
    'OWNER',
    'en',
    [
      ...['Dashboard', 'Branches', 'Children', 'Staff', 'Billing', 'Reports', 'Messages'],
      // Not in §06: BR-14 has the owner see what waits in every branch.
      ...['Incidents', 'Announcements', 'Settings', 'Audit log', 'Subscription', 'Exports'],
    ],
  ],
  [
    'BRANCH_MANAGER',
    'en',
    [
      ...['Dashboard', 'Classrooms', 'Children', 'Attendance', 'Incidents', 'Staff', 'Messages'],
      // Not in §06: KF-S4-RPT-003 lets the manager approve a report for the teacher, and
      // KF-S7-FE-002 shows each role its part of the audit log.
      ...['Reports', 'Approvals', 'Announcements', 'Audit log'],
    ],
  ],
  [
    'OWNER',
    'ar',
    [
      ...['لوحة المتابعة', 'الفروع', 'الأطفال', 'الموظفون', 'الفوترة', 'التقارير', 'الرسائل'],
      ...['الحوادث', 'الإعلانات', 'الإعدادات', 'سجل التدقيق', 'الاشتراك', 'التصدير'],
    ],
  ],
];
for (const [role, locale, labels] of NAVIGATION) {
  test(`${locale}: ${role} sees exactly their navigation`, async ({ page, context }) => {
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    await signIn(context, role);
    await page.goto('/');
    await expect(page.locator('aside').getByRole('link')).toHaveText([...labels]);
  });
}

test('roles changed on the server redraw the navigation', async ({ page, context }) => {
  const auth = await signIn(context, 'OWNER');
  auth.roles = ['ACCOUNTANT'];
  await page.goto('/console');
  await expect(page.locator('aside').getByRole('link').first()).toHaveText('الفوترة');
  await expect(page.locator('aside').getByRole('link')).toHaveCount(6);
});

test('a surface that is no longer theirs is left', async ({ page, context }) => {
  const auth = await signIn(context, 'OWNER');
  auth.roles = ['TEACHER'];
  await page.goto('/console');
  await expect(page).toHaveURL('/teacher');
});

test('a wrong password says so, keeps the address and can be corrected', async ({
  page,
  context,
}) => {
  await fakeAuth(context, ['OWNER']);
  await page.goto('/login');
  await page.getByRole('button', { name: 'دخول' }).click();
  await expect(page.getByLabel('البريد الإلكتروني')).toBeFocused();
  await expect(page.getByText('اكتب كلمة المرور.')).toBeVisible();

  await submitLogin(page, 'wrong');
  await expect(page.getByRole('alert').filter({ hasText: 'غير صحيحة' })).toBeVisible();
  await expect(page.getByLabel('البريد الإلكتروني')).toHaveValue(EMAIL);
  await expectAccessible(page);
  await submitLogin(page);
  await expect(page).toHaveURL('/console');
});

test('a suspended nursery is told so at sign-in', async ({ page, context }) => {
  await fakeAuth(context, ['OWNER']);
  await context.route('**/api/v1/auth/login', (route) =>
    route.fulfill(problem(403, 'TENANT_SUSPENDED')),
  );
  await page.goto('/login');
  await submitLogin(page);
  await expect(page.getByText('حساب الحضانة موقوف. تواصل مع الإدارة.')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test('an address at two nurseries signs in with the nursery code', async ({ page, context }) => {
  await fakeAuth(context, ['OWNER']);
  const sent: unknown[] = [];
  await context.route('**/api/v1/auth/login', (route) => {
    const body = route.request().postDataJSON() as { tenant?: string };
    sent.push(body.tenant);
    return body.tenant === TENANT.slug
      ? route.fallback()
      : route.fulfill(problem(401, 'AUTH_INVALID_CREDENTIALS'));
  });
  await page.goto('/login');
  await expect(page.getByLabel('رمز الحضانة')).toHaveCount(0);
  await submitLogin(page);
  await page.getByLabel('رمز الحضانة').fill(' Sunrise ');
  await expectAccessible(page);
  await submitLogin(page);
  await expect(page).toHaveURL('/console');
  expect(sent).toEqual([undefined, TENANT.slug]);
  await page.getByRole('button', { name: 'الحساب' }).click();
  await expect(page.getByText(TENANT.name.ar)).toBeVisible();
});

test('an account without a role is told so and goes nowhere', async ({ page, context }) => {
  await fakeAuth(context, []);
  await page.goto('/login');
  await submitLogin(page);
  await expect(page.getByRole('alert').filter({ hasText: 'ليس له دور' })).toBeVisible();
  await expect(page).toHaveURL('/login');
});

/** Acceptance 3, first half: `/platform/health` stands in for any page with a call. */
test('an expired token is refreshed without a trace on the page', async ({ page, context }) => {
  const auth = await signIn(context, 'SUPER_ADMIN');
  await page.goto('/platform');
  await expect.poll(() => auth.calls.me).toBe(1);

  let first = true;
  await context.route('**/api/v1/auth/me', (route) => {
    if (!first) return route.fallback();
    first = false;
    return route.fulfill(problem(401, 'AUTH_TOKEN_EXPIRED'));
  });
  await page.getByRole('main').evaluate((main) => {
    const draft = document.createElement('textarea');
    draft.setAttribute('aria-label', 'draft');
    main.append(draft);
  });
  await page.getByLabel('draft').fill('not saved yet');
  await staleFocus(page);
  await expect.poll(() => auth.calls.refresh).toBe(2);
  await expect.poll(() => auth.calls.me).toBe(2);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('draft')).toHaveValue('not saved yet');
});

/** Comes back to the tab after the user's details went stale, so they are asked for again. */
async function staleFocus(page: Page): Promise<void> {
  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 5 * 60_000;
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('visibilitychange'));
  });
}

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: when refresh fails, sign-in opens over the page and keeps the draft`, async ({
    page,
    context,
  }) => {
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    const auth = await signIn(context, 'SUPER_ADMIN');
    await context.route(READY, (route) => route.fulfill(health({ postgres: true })));
    await page.goto('/platform/health');
    await expect.poll(() => auth.calls.me).toBe(1);
    await page.getByRole('main').evaluate((main) => {
      const draft = document.createElement('textarea');
      draft.setAttribute('aria-label', 'draft');
      main.append(draft);
    });
    await page.getByLabel('draft').fill('not saved yet');

    auth.alive = false;
    let revoked = true;
    await context.route('**/api/v1/auth/me', (route) =>
      revoked && !auth.alive
        ? route.fulfill(problem(401, 'AUTH_SESSION_REVOKED'))
        : route.fallback(),
    );
    await staleFocus(page);
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();

    await expect(dialog.getByRole('textbox').first()).toHaveValue(EMAIL);
    await expect(dialog.getByRole('textbox').first()).not.toBeEditable();
    await expect(dialog.locator('input[name=password]')).toBeFocused();
    await dialog.locator('input[name=password]').fill(PASSWORD);
    revoked = false;
    const login = page.waitForRequest('**/api/v1/auth/login');
    await dialog.locator('button[type=submit]').click();
    expect((await login).postDataJSON()).toMatchObject({ email: EMAIL, tenant: TENANT.slug });
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL('/platform/health');
    await expect(page.getByLabel('draft')).toHaveValue('not saved yet');
  });
}

test('a page opened after the session ended goes to sign-in and back', async ({
  page,
  context,
}) => {
  const auth = await signIn(context, 'OWNER');
  auth.alive = false;
  await page.goto('/console/staff');
  await expect(page).toHaveURL('/login?next=%2Fconsole%2Fstaff');
  await submitLogin(page);
  await expect(page).toHaveURL('/console/staff');
});

test('two tabs that refresh together both keep the session', async ({ page, context }) => {
  const auth = await signIn(context, 'OWNER');
  let conflict = true;
  await context.route('**/api/v1/auth/refresh', (route) => {
    if (!conflict) return route.fallback();
    conflict = false;
    return route.fulfill(problem(409, 'VERSION_CONFLICT'));
  });
  await page.goto('/console');
  await expect.poll(() => auth.calls.me).toBe(1);
  await expect(page).toHaveURL('/console');
});

test('the CSRF cookie is echoed on refresh', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  await context.addCookies([{ name: 'kf_csrf', value: 'abc', domain: 'localhost', path: '/' }]);
  const refresh = page.waitForRequest('**/api/v1/auth/refresh');
  await page.goto('/console');
  expect(await (await refresh).headerValue('x-csrf-token')).toBe('abc');
});

test('signing out empties the device and signs out the other tabs', async ({ page, context }) => {
  const auth = await signIn(context, 'TEACHER');
  await page.goto('/teacher');
  const stored = () => page.evaluate((name) => caches.has(name), PAGE_CACHE);
  await expect.poll(stored).toBe(true);
  const other = await context.newPage();
  await other.goto('/teacher');
  await expect.poll(() => auth.calls.me).toBe(2);

  await page.getByRole('button', { name: 'الحساب' }).click();
  await expect(page.getByText(EMAIL)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'تسجيل الخروج' }).click();
  await expect(page).toHaveURL('/login');
  await expect(other).toHaveURL('/login');
  expect(auth.calls.logout).toBe(1);
  expect(await stored()).toBe(false);
  expect((await context.cookies()).map(({ name }) => name)).not.toContain(SESSION_COOKIE);
  await page.goto('/teacher');
  await expect(page).toHaveURL('/login?next=%2Fteacher');
});

test('a sign-out the server did not hear is not pretended', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  await context.route('**/api/v1/auth/logout', (route) => route.abort());
  await page.goto('/console');
  await page.getByRole('button', { name: 'الحساب' }).click();
  await page.getByRole('button', { name: 'تسجيل الخروج' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'لم يتم تسجيل الخروج' })).toBeVisible();
  await expect(page).toHaveURL('/console');
});

test('a receptionist can move from the console to the gate', async ({ page, context }) => {
  await signIn(context, 'RECEPTIONIST');
  await page.goto('/console');
  await page.getByRole('button', { name: 'الحساب' }).click();
  await page.getByRole('link', { name: 'الانتقال إلى وضع البوابة' }).click();
  await expect(page).toHaveURL('/gate');
});

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: the sign-in page is accessible and fits a phone`, async ({ page, context }) => {
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 360, height: 740 });
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto('/login');
      await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
      await expectAccessible(page);
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });
}
