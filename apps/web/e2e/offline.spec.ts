/** KF-S0-FE-006 acceptance: the app survives losing the network. Its writes: sync-matrix.spec.ts. */
import { expect, test, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { expectAccessible, readyForOffline, signIn } from './support';

const banner = (page: Page) => page.getByTestId('offline-banner');

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: every teacher page opens offline`, async ({ page, context }) => {
    await signIn(context, 'TEACHER');
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    await page.goto('/teacher');
    await readyForOffline(page, '/teacher');
    await readyForOffline(page, '/teacher/inbox');

    await context.setOffline(true);
    await page.reload();
    await expect(banner(page)).toContainText(locale === 'ar' ? 'غير متصل' : 'Offline');
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    const fonts = await page.evaluate(() =>
      document.fonts.load('600 1em "IBM Plex Sans Arabic"', 'ع').then(({ length }) => length),
    );
    expect(fonts).toBe(1);
    await expectAccessible(page);

    const nav = page.getByRole('navigation');
    for (const path of ['/teacher/children', '/teacher/inbox', '/teacher']) {
      await nav.locator(`a[href="${path}"]`).click();
      await expect(page).toHaveURL(path);
      await expect(nav.locator(`a[href="${path}"]`)).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
  });
}

test('a page that was never stored shows the offline page', async ({ page, context }) => {
  await signIn(context, 'TEACHER');
  await page.goto('/teacher');
  await readyForOffline(page, '/teacher');
  await context.setOffline(true);
  await page.goto('/teacher/not-stored');
  await expect(page.getByRole('heading', { name: 'لا يوجد اتصال بالإنترنت' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No internet connection' })).toBeVisible();
  await expectAccessible(page);
});

test('a page the user may no longer open is not kept', async ({ page, context }) => {
  await signIn(context, 'TEACHER');
  await page.goto('/teacher');
  await readyForOffline(page, '/teacher');
  await signIn(context, 'PARENT');
  expect((await page.goto('/teacher'))?.status()).toBe(404);
  await context.setOffline(true);
  await page.goto('/teacher');
  await expect(page.getByRole('heading', { name: 'No internet connection' })).toBeVisible();
});

test('the console neither registers a worker nor shows the banner', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  await page.goto('/console');
  expect(
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
  ).toBe(0);
  await expect(banner(page)).toHaveCount(0);
});

for (const [role, surface] of [
  ['TEACHER', 'teacher'],
  ['PARENT', 'parent'],
] as const) {
  test(`${surface} is installable as its own app`, async ({ page, context }) => {
    await signIn(context, role);
    await page.goto(`/${surface}`);
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    const manifest = await (await page.request.get(href as string)).json();
    expect(manifest).toMatchObject({
      id: `/${surface}`,
      start_url: `/${surface}`,
      scope: `/${surface}`,
      display: 'standalone',
      lang: 'ar',
      dir: 'rtl',
    });
    for (const { src } of manifest.icons as { src: string }[]) {
      expect((await page.request.get(src)).headers()['content-type']).toBe('image/png');
    }
    const english = await page.request.get(`/manifests/${surface}/en`);
    expect(await english.json()).toMatchObject({ id: `/${surface}`, lang: 'en', dir: 'ltr' });
    expect((await english.json()).name).toMatch(/^[ -~·]+$/);
    // Chromium's own check of the manifest.
    const session = await context.newCDPSession(page);
    const { installabilityErrors } = await session.send('Page.getInstallabilityErrors');
    expect(installabilityErrors.filter(({ errorId }) => errorId !== 'in-incognito')).toEqual([]);
  });
}
