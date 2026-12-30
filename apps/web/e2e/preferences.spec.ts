/** KF-S5-NOTIF-002: what a person is told and how, and push on a device. */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { components } from '@kf/contracts';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { fakeInbox } from './inbox-api';
import { expectAccessible, problem, signIn } from './support';

type Preferences = components['schemas']['NotificationPreferences'];
const PHONE = { width: 390, height: 844 };
const CATEGORIES = [
  ...(['SAFETY', 'ATTENDANCE', 'REPORTS'] as const),
  ...(['INCIDENTS', 'MESSAGES', 'ANNOUNCEMENTS'] as const),
];
interface Kept {
  shown: unknown[][];
  readonly registration: ServiceWorkerRegistration;
}
const SUBSCRIPTION = '0198f2c4-7d1e-7abc-8def-0000004c0001';

async function fakePreferences(context: BrowserContext, { push = false } = {}) {
  const channels = (
    push ? ['IN_APP', 'PUSH', 'EMAIL'] : ['IN_APP', 'EMAIL']
  ) as Preferences['channels'];
  const api = {
    failNext: false,
    puts: [] as unknown[],
    push: [] as string[],
    data: {
      channels,
      push_public_key: push ? 'BPublicKey' : null,
      preferences: CATEGORIES.flatMap((category) =>
        (['IN_APP', 'PUSH', 'EMAIL', 'SMS'] as const).map((channel) => ({
          category,
          channel,
          enabled: true,
          is_locked: category === 'SAFETY',
        })),
      ),
    } as Preferences,
  };
  await fakeInbox(context);
  await context.route('**/api/v1/notification-preferences', (route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      if (api.failNext) {
        api.failNext = false;
        return route.fulfill(problem(500, 'INTERNAL_ERROR'));
      }
      const { preferences } = request.postDataJSON() as Pick<Preferences, 'preferences'>;
      api.puts.push(preferences);
      api.data = {
        ...api.data,
        preferences: api.data.preferences.map((row) => ({
          ...row,
          ...preferences.find(
            ({ category, channel }) => category === row.category && channel === row.channel,
          ),
        })),
      };
    }
    return route.fulfill({ json: { data: api.data } });
  });
  await context.route('**/api/v1/push-subscriptions**', (route) => {
    const method = route.request().method();
    api.push.push(method);
    return method === 'DELETE'
      ? route.fulfill({ status: 204 })
      : route.fulfill({
          status: 201,
          json: { data: { id: SUBSCRIPTION, created_at: new Date().toISOString() } },
        });
  });
  return api;
}

/** The browser of the tests reaches no push service, so its subscription is made up. */
const fakePushService = (page: Page, permission: NotificationPermission) =>
  page.addInitScript((answer) => {
    const KEY = 'test-push';
    const made = () =>
      localStorage.getItem(KEY)
        ? {
            toJSON: () => ({
              endpoint: 'https://push.example/1',
              keys: { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) },
            }),
            unsubscribe: async () => {
              localStorage.removeItem(KEY);
              return true;
            },
          }
        : null;
    Object.defineProperty(Notification, 'permission', {
      get: () => (answer === 'denied' ? 'denied' : 'default'),
    });
    Notification.requestPermission = async () => answer;
    PushManager.prototype.getSubscription = async () => made() as unknown as PushSubscription;
    PushManager.prototype.subscribe = async () => {
      localStorage.setItem(KEY, '1');
      return made() as unknown as PushSubscription;
    };
  }, permission);

test('a box is saved when it is ticked, safety is locked, and only working channels show', async ({
  page,
  context,
}) => {
  await signIn(context, 'PARENT');
  await page.setViewportSize(PHONE);
  const api = await fakePreferences(context);
  await page.goto('/parent/inbox');
  await page.getByRole('link', { name: 'إعدادات الإشعارات' }).click();
  const safety = page.getByRole('group', { name: 'تنبيهات السلامة' });
  await expect(safety.getByText('ولا يمكن إيقافها', { exact: false })).toBeVisible();
  for (const box of await safety.getByRole('checkbox').all()) {
    await expect(box).toBeChecked();
    await expect(box).toBeDisabled();
  }
  await expect(page.getByText('رسالة نصية')).toHaveCount(0);
  await expect(page.getByText('الإشعارات على هذا الجهاز')).toHaveCount(0);
  const email = page
    .getByRole('group', { name: 'الحضور والانصراف' })
    .getByRole('checkbox', { name: 'بريد إلكتروني' });
  await email.click();
  await expect(email).not.toBeChecked();
  await expect
    .poll(() => api.puts)
    .toEqual([[{ category: 'ATTENDANCE', channel: 'EMAIL', enabled: false }]]);
  // What was not saved does not look as if it were.
  api.failNext = true;
  await email.click();
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await expect(email).not.toBeChecked();
  await page.reload();
  await expect(email).not.toBeChecked();
});

for (const role of ['OWNER', 'BRANCH_MANAGER'] as const) {
  test(`${role} chooses their own notifications too (DISC-047)`, async ({ page, context }) => {
    await signIn(context, role);
    const api = await fakePreferences(context);
    await page.goto('/console/preferences');
    const box = (group: string) =>
      page.getByRole('group', { name: group }).getByRole('checkbox', { name: 'بريد إلكتروني' });
    await expect(box('تنبيهات السلامة')).toBeDisabled();
    await box('التقارير').click();
    await expect(box('التقارير')).not.toBeChecked();
    await expect
      .poll(() => api.puts)
      .toEqual([[{ category: 'REPORTS', channel: 'EMAIL', enabled: false }]]);
  });
}

test('push is switched on and off for one device, and signing out switches it off', async ({
  page,
  context,
}) => {
  await signIn(context, 'PARENT');
  await fakePushService(page, 'granted');
  const api = await fakePreferences(context, { push: true });
  await context.route('**/api/v1/auth/logout', (route) => route.fulfill({ status: 204 }));
  await page.goto('/parent/preferences');
  await page.getByRole('button', { name: 'تفعيل الإشعارات' }).click();
  await expect(page.getByText('مفعّلة على هذا الجهاز.', { exact: true })).toBeVisible();
  expect(api.push).toContain('POST');
  await page.getByRole('button', { name: 'إيقاف الإشعارات' }).click();
  await expect(page.getByText('غير مفعّلة على هذا الجهاز.')).toBeVisible();
  expect(api.push).toContain('DELETE');

  await page.getByRole('button', { name: 'تفعيل الإشعارات' }).click();
  await expect(page.getByRole('button', { name: 'إيقاف الإشعارات' })).toBeVisible();
  await page.getByRole('button', { name: 'الحساب' }).click();
  await page.getByRole('button', { name: 'تسجيل الخروج' }).click();
  await expect(page).toHaveURL(/\/login/);
  expect(await page.evaluate(() => localStorage.getItem('test-push'))).toBeNull();
});

test('a browser that blocks notifications says how to allow them', async ({ page, context }) => {
  await signIn(context, 'PARENT');
  await fakePushService(page, 'denied');
  await fakePreferences(context, { push: true });
  await page.goto('/parent/preferences');
  await expect(page.getByText('المتصفح يمنع الإشعارات', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'تفعيل الإشعارات' })).toHaveCount(0);
});

test('a push shows a text without a child’s name, and an address outside the app is not kept', async ({
  page,
  context,
}) => {
  await signIn(context, 'PARENT');
  await fakePreferences(context, { push: true });
  await page.goto('/parent/preferences');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  // The headless browser of CI shows no notifications, so the worker's request to show one is kept.
  const [worker] = context.serviceWorkers();
  await worker!.evaluate(() => {
    const scope = globalThis as unknown as Kept;
    scope.shown = [];
    scope.registration.showNotification = async (_title, options) => {
      scope.shown.push([options?.body, options?.data]);
    };
  });
  const devtools = await context.newCDPSession(page);
  const registration = new Promise<string>((resolve) => {
    devtools.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      const [first] = registrations;
      if (first) resolve(first.registrationId);
    });
  });
  await devtools.send('ServiceWorker.enable');
  const registrationId = await registration;
  const { origin } = new URL(page.url());
  const push = (data: object) =>
    devtools.send('ServiceWorker.deliverPushMessage', {
      origin,
      registrationId,
      data: JSON.stringify(data),
    });
  await push({ type: 'ReportPublished', url: '/parent/inbox' });
  await push({ type: 'SomethingNew', url: 'https://evil.test/' });
  await expect
    .poll(() => worker!.evaluate(() => (globalThis as unknown as Kept).shown))
    .toEqual([
      ['تقرير يومي جديد', '/parent/inbox'],
      ['لديك إشعار جديد من الحضانة', '/'],
    ]);
});

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: the preferences are accessible on a phone`, async ({ page, context }) => {
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    await signIn(context, 'TEACHER');
    await page.setViewportSize(PHONE);
    await fakePushService(page, 'granted');
    await fakePreferences(context, { push: true });
    await page.goto('/teacher/preferences');
    await expect(page.getByRole('group')).toHaveCount(6);
    await expectAccessible(page);
    if (process.env.KF_SHOTS) {
      const path = `${process.env.KF_SHOTS}/preferences-${locale}.png`;
      await page.screenshot({ path, fullPage: true });
    }
  });
}
