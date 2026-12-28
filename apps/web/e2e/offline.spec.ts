/** KF-S0-FE-006 acceptance: the app and its writes survive losing the network. */
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Page,
  type Request,
} from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { PAGE_CACHE } from '../lib/offline/pages';
import { expectAccessible, signIn } from './support';

const SYNC = '**/stub-sync/*';

/** Waits until the worker controls the page and has stored `path`. */
async function readyForOffline(page: Page, path: string): Promise<void> {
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

/** Reads IndexedDB directly, not through the app. */
const storedEvents = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ clientEventId: string; batch: { key: string } | null }[]>((resolve, reject) => {
        const open = indexedDB.open('kf-write-queue-teacher');
        open.onerror = () => reject(new Error('open failed'));
        open.onsuccess = () => {
          const all = open.result.transaction('events').objectStore('events').getAll();
          all.onsuccess = () => {
            open.result.close();
            resolve(all.result);
          };
        };
      }),
  );

const storedIds = async (page: Page) =>
  (await storedEvents(page)).map(({ clientEventId }) => clientEventId);

const sentIds = (request: Request) =>
  (request.postDataJSON() as { events: { client_event_id: string }[] }).events.map(
    ({ client_event_id }) => client_event_id,
  );

function recordSyncs(context: BrowserContext): Request[] {
  const requests: Request[] = [];
  context.on('request', (request) => {
    if (request.url().includes('/stub-sync/')) requests.push(request);
  });
  return requests;
}

const banner = (page: Page) => page.getByTestId('offline-banner');
const addEvent = (page: Page) => page.getByRole('button', { name: 'Add event' }).click();

test('queued writes survive a browser restart and sync in one batch', async ({
  baseURL,
}, testInfo) => {
  const { launchOptions } = testInfo.project.use;
  const launch = () =>
    chromium.launchPersistentContext(testInfo.outputPath('profile'), {
      ...launchOptions,
      baseURL: baseURL as string,
    });

  let context = await launch();
  await signIn(context, 'TEACHER');
  let page = await context.newPage();
  await page.goto('/stub-offline');
  await readyForOffline(page, '/stub-offline');

  await context.setOffline(true);
  await page.reload();
  for (const count of [1, 2, 3]) {
    await addEvent(page);
    await expect(page.getByRole('listitem')).toHaveCount(count);
  }
  await expect(banner(page)).toContainText('3 تغييرات في الانتظار');
  const queued = await storedIds(page);
  expect(queued).toHaveLength(3);
  await context.close();

  context = await launch();
  await context.setOffline(true);
  const syncs = recordSyncs(context);
  page = await context.newPage();
  await page.goto('/stub-offline');
  await expect(page.getByRole('listitem')).toHaveCount(3);
  expect(await storedIds(page)).toEqual(queued);
  expect(syncs).toHaveLength(0);

  await context.setOffline(false);
  await expect(page.getByRole('listitem')).toHaveCount(0);
  await expect(banner(page)).toBeEmpty();
  expect(await storedIds(page)).toEqual([]);
  expect(syncs.map(sentIds)).toEqual([queued]);
  expect(await syncs[0]?.headerValue('idempotency-key')).toMatch(/^[0-9a-f-]{36}$/);
  await context.close();
});

test('a failed sync keeps the events and retries the same batch', async ({ page, context }) => {
  await signIn(context, 'TEACHER');
  const syncs = recordSyncs(context);
  let failing = true;
  await context.route(SYNC, (route) =>
    failing ? route.fulfill({ status: 503 }) : route.continue(),
  );

  await page.goto('/stub-offline');
  await addEvent(page);
  await expect(banner(page)).toContainText('تعذّرت المزامنة');
  await expect.poll(() => syncs.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  expect(await storedIds(page)).toHaveLength(1);

  failing = false;
  await expect(page.getByRole('listitem')).toHaveCount(0, { timeout: 15_000 });
  await expect(banner(page)).toBeEmpty();
  const keys = await Promise.all(syncs.map((sync) => sync.headerValue('idempotency-key')));
  expect(new Set(keys).size).toBe(1);
  expect(new Set(syncs.map((sync) => sync.postData())).size).toBe(1);
});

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
