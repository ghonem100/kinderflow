/** The owner's branches and the branch manager's classrooms (Design §06; KF-S1-TENANT-003, -004). */
import { expect, test, type BrowserContext } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { BEES, MAADI, NASR, SPARROWS, fakePlaces } from './places-api';
import { expectAccessible, problem, signIn } from './support';

const english = (context: BrowserContext) =>
  context.addCookies([{ name: LOCALE_COOKIE, value: 'en', domain: 'localhost', path: '/' }]);

test('an owner adds a branch, and a wrong field is named before anything is sent', async ({
  page,
  context,
}) => {
  await signIn(context, 'OWNER');
  const api = await fakePlaces(context);
  await page.goto('/console/branches');
  await expect(page.getByRole('row', { name: /مدينة نصر/ })).toContainText('2');
  await page.getByRole('button', { name: 'إضافة فرع' }).click();
  const sheet = page.getByRole('dialog', { name: 'إضافة فرع' });
  await sheet.getByLabel('الاسم بالعربية').fill('الشيخ زايد');
  await sheet.getByLabel('الاسم بالإنجليزية').fill('Sheikh Zayed');
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet.getByLabel('موعد الإغلاق')).toBeFocused();
  expect(api.writes).toEqual([]);
  await sheet.getByLabel('موعد الإغلاق').fill('17:30');
  await sheet.getByLabel('مهلة الاستلام المتأخر بالدقائق').fill('١٠');
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'الشيخ زايد' })).toBeVisible();
  expect(api.writes).toEqual([
    {
      method: 'POST',
      path: '/branches',
      body: {
        name: { ar: 'الشيخ زايد', en: 'Sheikh Zayed' },
        closing_time: '17:30',
        late_pickup_grace_minutes: 10,
        phone: null,
        address: null,
      },
    },
  ]);
});

test('an edit sends only what changed, and archiving asks first', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  const api = await fakePlaces(context);
  await page.goto(`/console/branches/${MAADI}`);
  await page.getByRole('button', { name: 'تعديل', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'تعديل بيانات الفرع' });
  await sheet.getByLabel('العنوان').fill('');
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet).toHaveCount(0);
  expect(api.writes.at(-1)).toMatchObject({ method: 'PATCH', body: { address: null } });
  expect(Object.keys(api.writes.at(-1)!.body as object)).toEqual(['address']);

  await page.getByRole('button', { name: 'أرشفة' }).click();
  const ask = page.getByRole('alertdialog');
  await expect(ask).toContainText('لا يمكن إعادة فتح الفرع');
  await ask.getByRole('button', { name: 'أرشفة الفرع' }).click();
  await expect(ask).toHaveCount(0);
  await expect(page.getByRole('main').getByText('مؤرشف', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'تعديل', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'إضافة فصل' })).toHaveCount(0);
});

test('a manager adds a classroom, opens a draft and cannot archive a full one', async ({
  page,
  context,
}) => {
  await signIn(context, 'BRANCH_MANAGER');
  const api = await fakePlaces(context, { manager: true });
  await page.goto('/console/classrooms');
  const card = page.getByRole('listitem').filter({ hasText: 'العصافير' });
  await expect(card).toContainText(/1\u2069 من \u206620/);
  await expect(card).toContainText('هدى سمير');
  await expect(card).toContainText('سنتان فأكثر، والحد الأعلى 3 سنوات و6 أشهر');

  await page.getByRole('button', { name: 'إضافة فصل' }).click();
  const sheet = page.getByRole('dialog', { name: 'إضافة فصل' });
  await sheet.getByLabel('الاسم بالعربية').fill('الفراشات');
  await sheet.getByLabel('الاسم بالإنجليزية').fill('Butterflies');
  await sheet.getByLabel('السعة').fill('15');
  await sheet.getByLabel('أصغر عمر بالشهور').fill('12');
  await sheet.getByLabel('العمر الأقصى بالشهور').fill('24');
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet).toHaveCount(0);
  expect(api.writes.at(-1)?.body).toEqual({
    branch_id: NASR,
    name: { ar: 'الفراشات', en: 'Butterflies' },
    capacity: 15,
    age_range: { min_months: 12, max_months: 24 },
    status: 'ACTIVE',
  });

  await page.goto(`/console/classrooms/${BEES}`);
  await page.getByRole('button', { name: 'فتح الفصل' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'فتح الفصل' }).click();
  await expect(page.getByRole('button', { name: 'فتح الفصل' })).toHaveCount(0);
  expect(api.writes.at(-1)).toMatchObject({ method: 'PATCH', body: { status: 'ACTIVE' } });

  await page.goto(`/console/classrooms/${SPARROWS}`);
  await expect(page.getByRole('link', { name: 'ليلى أحمد' })).toBeVisible();
  await expect(page.getByText('فول سوداني')).toBeVisible();
  await page.getByRole('button', { name: 'أرشفة' }).click();
  const ask = page.getByRole('alertdialog');
  await ask.getByRole('button', { name: 'أرشفة الفصل' }).click();
  await expect(ask).toContainText('انقل الأطفال من الفصل قبل أرشفته.');
});

test("a manager has no page for a branch, but can edit their own branch's details", async ({
  page,
  context,
}) => {
  await signIn(context, 'BRANCH_MANAGER');
  await fakePlaces(context, { manager: true });
  expect((await page.goto('/console/branches'))?.status()).toBe(404);
  await page.goto('/console/classrooms');
  await page.getByRole('button', { name: 'تعديل بيانات الفرع' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('an age range the API refuses is marked on its field', async ({ page, context }) => {
  await signIn(context, 'BRANCH_MANAGER');
  await fakePlaces(context, { manager: true });
  await context.route('**/api/v1/classrooms/*', (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    const refused = problem(422, 'VALIDATION_FAILED');
    const errors = [{ pointer: '/age_range/max_months', code: 'ageRange', message: '' }];
    return route.fulfill({ ...refused, json: { ...refused.json, errors } });
  });
  await page.goto(`/console/classrooms/${SPARROWS}`);
  await page.getByRole('button', { name: 'تعديل', exact: true }).click();
  await page.getByLabel('العمر الأقصى بالشهور').fill('10');
  await page.getByRole('button', { name: 'حفظ' }).click();
  await expect(page.getByText('اكتب عمرًا أكبر من أصغر عمر', { exact: false })).toBeVisible();
  await expect(page.getByLabel('العمر الأقصى بالشهور')).toBeFocused();
});

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: branches and classrooms are accessible`, async ({ page, context }) => {
    test.slow();
    if (locale === 'en') await english(context);
    await signIn(context, 'OWNER');
    await fakePlaces(context);
    for (const [name, path] of [
      ['branches', '/console/branches'],
      ['branch', `/console/branches/${NASR}`],
      ['classroom', `/console/classrooms/${SPARROWS}`],
      ['classrooms', '/console/classrooms'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.locator('main .animate-skeleton')).toHaveCount(0);
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await expectAccessible(page);
        const wide = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(wide).toBeLessThanOrEqual(width);
        if (process.env.KF_SHOTS) {
          const file = `${process.env.KF_SHOTS}/${name}-${width}-${locale}.png`;
          await page.screenshot({ path: file, fullPage: true });
        }
      }
    }
  });
}
