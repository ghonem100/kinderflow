/** KF-S0-FE-001 acceptance: shells, 404 without existence leak, error boundary. */
import { expect, test } from '@playwright/test';
import { STUB_FAIL_COOKIE } from '../lib/session';
import type { Role, Surface } from '../lib/surfaces';
import { expectAccessible, signIn } from './support';

const HOMES: readonly (readonly [Role, Surface])[] = [
  ['OWNER', 'console'],
  ['TEACHER', 'teacher'],
  ['PARENT', 'parent'],
  ['RECEPTIONIST', 'gate'],
  ['SUPER_ADMIN', 'platform'],
];

for (const [role, surface] of HOMES) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`${surface} renders its shell and is accessible (${colorScheme})`, async ({
      page,
      context,
    }) => {
      await page.emulateMedia({ colorScheme });
      await signIn(context, role);
      await page.goto('/');
      await expect(page).toHaveURL(`/${surface}`);
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('main h1')).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'التنقل الرئيسي' })).toHaveCount(
        surface === 'gate' ? 0 : 1,
      );
      await expectAccessible(page);
    });
  }

  test(`${surface} error boundary shows the trace id`, async ({ page, context }) => {
    const traceId = '0198f2c4-7d1e-7abc-8def-0123456789ab';
    await signIn(context, role);
    await context.addCookies([
      { name: STUB_FAIL_COOKIE, value: traceId, domain: 'localhost', path: '/' },
    ]);
    await page.goto(`/${surface}`);
    await expect(page.getByTestId('trace-id')).toHaveText(traceId);
  });
}

test('an unauthorized route is indistinguishable from a missing one', async ({ page, context }) => {
  await signIn(context, 'PARENT');
  const seen = [];
  for (const path of ['/console', '/console/billing', '/parent/nope', '/no-such-page']) {
    const response = await page.goto(path);
    seen.push([response?.status(), await page.locator('main').innerText()]);
  }
  expect(seen[0]?.[0]).toBe(404);
  for (const entry of seen) expect(entry).toEqual(seen[0]);
});

test('signed out, every surface path leads to sign-in, whether it exists or not', async ({
  request,
}) => {
  for (const path of [...HOMES.map(([, surface]) => `/${surface}`), '/console/nope']) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toContain(`/login?next=${encodeURIComponent(path)}`);
  }
});

test('gate mode stays light when the system is dark', async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await signIn(context, 'RECEPTIONIST');
  await page.goto('/gate');
  const background = await page
    .locator('header')
    .evaluate((element) => getComputedStyle(element).backgroundColor);
  // Chromium reports the token in its authored color space; 1 is white.
  expect(background).toMatch(/^oklch\(1 |^rgb\(255, 255, 255\)/);
});

test('console adapts: sidebar on desktop, drawer on tablet, bottom nav on phone', async ({
  page,
  context,
}) => {
  await signIn(context, 'OWNER');
  await page.goto('/console');
  const sidebar = page.locator('aside');
  await expect(sidebar).toBeVisible();
  expect((await sidebar.boundingBox())?.width).toBe(264);
  await page.getByRole('button', { name: 'طي القائمة' }).click();
  expect((await sidebar.boundingBox())?.width).toBe(72);

  await page.setViewportSize({ width: 820, height: 1100 });
  await expect(sidebar).toBeHidden();
  await page.getByRole('button', { name: 'فتح القائمة' }).click();
  const drawer = page.getByRole('dialog', { name: 'القائمة' });
  await expect(drawer).toBeVisible();
  // Inline-start is the right edge in Arabic.
  const box = await drawer.boundingBox();
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBe(820);
  await expectAccessible(page);
  await drawer.getByRole('link', { name: 'الموظفون' }).click();
  await expect(page).toHaveURL('/console/staff');
  await expect(drawer).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  const bottom = page.getByRole('navigation', { name: 'التنقل الرئيسي' });
  await expect(bottom.getByRole('link')).toHaveCount(4);
  await bottom.getByRole('button', { name: 'المزيد' }).click();
  await expect(drawer).toBeVisible();
});

test('phone shells meet the large touch target', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(context, 'TEACHER');
  await page.goto('/teacher');
  for (const link of await page.getByRole('navigation').getByRole('link').all()) {
    expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(56);
  }
});
