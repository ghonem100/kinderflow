/** KF-S1-FE-PLT-001 acceptance: a nursery provisioned from the platform console. */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { ROLES } from '../lib/surfaces';
import { expectAccessible, problem, signIn } from './support';

const TENANTS = '**/api/v1/platform/tenants*';

const tenant = (slug: string, status = 'ACTIVE') => ({
  id: crypto.randomUUID(),
  slug,
  name: { ar: `حضانة ${slug}`, en: `Nursery ${slug}` },
  status,
  contact_email: `${slug}@example.com`,
  contact_phone: null,
  version: 1,
  created_at: '2026-12-01T08:00:00Z',
  updated_at: '2026-12-01T08:00:00Z',
});

interface Create {
  readonly key: string | undefined;
  readonly body: { slug: string; owner: { email: string } };
}

/** Two tenants to a page, and a queue of answers for the next creations. */
async function fakeRegistry(context: BrowserContext, slugs: readonly string[]) {
  const registry = {
    rows: slugs.map((slug) => tenant(slug)),
    creates: [] as Create[],
    fail: [] as (() => object)[],
  };
  await context.route(TENANTS, (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      const body = request.postDataJSON() as Create['body'];
      registry.creates.push({ key: request.headers()['idempotency-key'], body });
      const failure = registry.fail.shift();
      if (failure) return route.fulfill(failure());
      const row = tenant(body.slug, 'PROVISIONING');
      registry.rows.push(row);
      return route.fulfill({
        status: 201,
        json: {
          data: {
            tenant: row,
            plan: 'SMALL',
            owner: {
              user_id: crypto.randomUUID(),
              email: body.owner.email,
              invitation_expires_at: '2027-01-04T10:00:00Z',
            },
          },
        },
      });
    }
    const query = new URL(request.url()).searchParams;
    const status = query.get('filter[status]');
    const rows = registry.rows.filter((row) => !status || row.status === status);
    const start = Number(query.get('cursor') ?? 0);
    const next = start + 2 < rows.length ? String(start + 2) : null;
    return route.fulfill({
      json: { data: rows.slice(start, start + 2), meta: { limit: 2, next_cursor: next } },
    });
  });
  return registry;
}

const rows = (page: Page) => page.getByRole('row').filter({ has: page.getByRole('cell') });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'حضانة جديدة' });

async function fillForm(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'حضانة جديدة' }).click();
  const form = sheet(page);
  await form.getByLabel('الاسم بالعربية').fill('حضانة الشروق');
  await form.getByLabel('الاسم بالإنجليزية').fill('Sunrise Nursery');
  await form.getByRole('radio', { name: 'صغيرة' }).check();
  await form.getByLabel('اسم المالك').fill('منى سالم');
  await form.getByLabel('بريد المالك').fill('mona@example.com');
}
const submit = (page: Page) =>
  sheet(page).getByRole('button', { name: 'إنشاء الحضانة وإرسال الدعوة' }).click();

test('a nursery is created, its owner invited, and the list shows it', async ({
  page,
  context,
}) => {
  await signIn(context, 'SUPER_ADMIN');
  const registry = await fakeRegistry(context, []);
  await page.goto('/platform');
  await expect(page.getByText('لا توجد حضانات بعد')).toBeVisible();
  await fillForm(page);
  await expect(sheet(page).getByLabel('رمز الحضانة')).toHaveValue('sunrise-nursery');
  await submit(page);

  await expect(sheet(page).getByRole('status')).toContainText('mona@example.com');
  await expect(sheet(page).getByRole('status')).toContainText('4 يناير 2027');
  await expectAccessible(page);
  await sheet(page).getByRole('button', { name: 'إغلاق' }).last().click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText('قيد التجهيز');
  expect(registry.creates[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
  expect(registry.creates[0]?.body).toEqual({
    slug: 'sunrise-nursery',
    name: { ar: 'حضانة الشروق', en: 'Sunrise Nursery' },
    plan: 'SMALL',
    owner: { email: 'mona@example.com', display_name: 'منى سالم' },
  });
});

test('a lost answer is retried with the same key, also while the first try still runs', async ({
  page,
  context,
}) => {
  await signIn(context, 'SUPER_ADMIN');
  const registry = await fakeRegistry(context, []);
  registry.fail.push(
    () => problem(503, 'SERVICE_UNAVAILABLE'),
    () => problem(409, 'DUPLICATE_RESOURCE'),
  );
  await page.goto('/platform');
  await fillForm(page);
  await submit(page);
  await expect(sheet(page).getByRole('alert')).toContainText('trace-from-server');
  await submit(page);
  await expect(sheet(page).getByRole('status')).toContainText('تم إنشاء');
  const keys = registry.creates.map(({ key }) => key);
  expect(keys).toHaveLength(3);
  expect(new Set(keys).size).toBe(1);
});

test('a taken code is named beside its field, and changed details get a new key', async ({
  page,
  context,
}) => {
  await signIn(context, 'SUPER_ADMIN');
  const registry = await fakeRegistry(context, []);
  registry.fail.push(() => problem(409, 'DUPLICATE_RESOURCE'));
  await page.goto('/platform');
  await fillForm(page);
  await submit(page);
  await expect(sheet(page).getByText('هذا الرمز مستخدم')).toBeVisible();
  await expect(sheet(page).getByLabel('رمز الحضانة')).toBeFocused();
  await sheet(page).getByLabel('رمز الحضانة').fill('sunrise-2');
  await submit(page);
  await expect(sheet(page).getByRole('status')).toContainText('تم إنشاء');
  const [first, second] = registry.creates.map(({ key }) => key);
  expect(second).not.toBe(first);
});

test('mistakes are named beside their fields and nothing is sent', async ({ page, context }) => {
  await signIn(context, 'SUPER_ADMIN');
  const registry = await fakeRegistry(context, []);
  await page.goto('/platform');
  await page.getByRole('button', { name: 'حضانة جديدة' }).click();
  await sheet(page).getByLabel('هاتف الحضانة').fill('abc');
  await submit(page);
  for (const text of [
    'اكتب الاسم بالعربية.',
    'اكتب الاسم بالإنجليزية.',
    'استخدم حرفين على الأقل',
    'اختر الباقة.',
    'اكتب رقم هاتف صحيحًا',
    'اكتب اسم المالك.',
    'اكتب بريدًا إلكترونيًا صحيحًا.',
  ]) {
    await expect(sheet(page).getByText(text)).toBeVisible();
  }
  await expect(sheet(page).getByLabel('الاسم بالعربية')).toBeFocused();
  expect(registry.creates).toHaveLength(0);
  await expectAccessible(page);

  // Closing hides the form and keeps what was typed.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'حضانة جديدة' }).click();
  await expect(sheet(page).getByLabel('هاتف الحضانة')).toHaveValue('abc');
});

test('the list loads more and filters by status', async ({ page, context }) => {
  await signIn(context, 'SUPER_ADMIN');
  const registry = await fakeRegistry(context, ['one', 'two', 'three']);
  registry.rows.push(tenant('four', 'SUSPENDED'));
  await page.goto('/platform');
  await expect(rows(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'عرض المزيد' }).click();
  await expect(rows(page)).toHaveCount(4);
  await expect(page.getByRole('button', { name: 'عرض المزيد' })).toHaveCount(0);
  await page.getByLabel('الحالة').selectOption('SUSPENDED');
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText('four');
});

test('the platform topbar is dark, and tenant roles find no such page', async ({
  page,
  context,
}) => {
  await signIn(context, 'SUPER_ADMIN');
  await fakeRegistry(context, []);
  const background = () =>
    page.locator('header').evaluate((node) => getComputedStyle(node).backgroundColor);
  await page.goto('/platform');
  const platform = await background();
  // Leave the page first: it reacts to its session disappearing.
  await page.goto('about:blank');
  for (const role of ROLES.filter((role) => role !== 'SUPER_ADMIN')) {
    await context.clearCookies();
    await signIn(context, role);
    expect((await context.request.get('/platform')).status(), role).toBe(404);
  }
  await context.clearCookies();
  await signIn(context, 'OWNER');
  await page.goto('/console');
  expect(await background()).not.toBe(platform);
});

for (const locale of ['ar', 'en'] as const) {
  for (const width of [390, 1280]) {
    test(`${locale}: the registry is accessible at ${width}px`, async ({ page, context }) => {
      await context.addCookies([
        { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
      ]);
      await page.setViewportSize({ width, height: 844 });
      await signIn(context, 'SUPER_ADMIN');
      await fakeRegistry(context, ['one', 'two']);
      await page.goto('/platform');
      await expect(rows(page)).toHaveCount(2);
      await expectAccessible(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBe(0);
    });
  }
}
