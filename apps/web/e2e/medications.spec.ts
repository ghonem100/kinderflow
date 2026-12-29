/** BR-06 on screen: a guardian signs, the manager approves, and either can withdraw. */
import type { components } from '@kf/contracts';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { BRANCH, LAYLA, MONA, defaults, fakeChildren } from './children-api';
import { expectAccessible, signIn } from './support';
import type { Role } from '../lib/surfaces';

type Authorization = components['schemas']['MedicationAuthorization'];
const ID = '0198f2c4-7d1e-7abc-8def-0000000d0001';
const day = (ahead: number) => new Date(Date.now() + ahead * 86_400_000).toISOString().slice(0, 10);

const augmentin = (more: Partial<Authorization> = {}): Authorization => ({
  id: ID,
  child: { id: LAYLA, name: { ar: 'ليلى أحمد', en: 'Layla Ahmed' } },
  branch_id: BRANCH,
  medication_name: 'Augmentin',
  dose: '5 مل',
  route: 'بالفم',
  window_start: '12:00',
  window_end: '13:00',
  valid_from: day(0),
  valid_until: day(5),
  instructions: 'بعد الأكل',
  status: 'PENDING',
  is_effective: false,
  signature: {
    guardian_id: MONA,
    signed_name: 'منى سالم',
    on_paper: false,
    signed_at: new Date().toISOString(),
  },
  approved_at: null,
  revoked_at: null,
  revoke_reason: null,
  version: 4,
  created_at: new Date().toISOString(),
  ...more,
});

async function open(context: BrowserContext, role: Role, rows: Authorization[] = [augmentin()]) {
  await signIn(context, role);
  return fakeChildren(context, { ...defaults(), medications: rows });
}
const tabOf = (surface: string) => `/${surface}/children/${LAYLA}?tab=medications`;
const cards = (page: Page) => page.getByRole('tabpanel').getByRole('listitem');

test('a parent signs a permission, and is told that it waits', async ({ page, context }) => {
  const api = await open(context, 'PARENT', []);
  await page.goto(tabOf('parent'));
  await page.getByRole('button', { name: 'إذن دواء جديد' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'توقيع وإرسال' }).click();
  await expect(sheet.getByText('اكتب اسم الدواء.')).toBeVisible();
  expect(api.writes).toEqual([]);
  // A parent signs for themself, so nobody asks who signs.
  await expect(sheet.getByRole('combobox')).toHaveCount(0);

  await sheet.getByLabel('اسم الدواء').fill('Augmentin');
  await sheet.getByLabel('الجرعة').fill('5 مل');
  await sheet.getByLabel('طريقة الإعطاء').fill('بالفم');
  await sheet.getByLabel('من', { exact: false }).first().fill('13:00');
  await sheet.getByLabel('إلى').fill('12:00');
  await sheet.getByLabel('آخر يوم').fill(day(5));
  await sheet.getByLabel('التوقيع: اكتب اسمك الكامل').fill('منى سالم');
  await sheet.getByRole('button', { name: 'توقيع وإرسال' }).click();
  await expect(sheet.getByText('اكتب وقتًا بعد وقت البداية.')).toBeVisible();
  await sheet.getByLabel('إلى').fill('14:00');
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'توقيع وإرسال' }).click();
  await expect(page.getByText('أُرسل الإذن. ينتظر موافقة مدير الفرع.')).toBeVisible();
  expect(api.writes).toMatchObject([
    {
      path: `/children/${LAYLA}/medication-authorizations`,
      body: {
        medication_name: 'Augmentin',
        window_start: '13:00',
        window_end: '14:00',
        signature: { signed_name: 'منى سالم' },
      },
    },
  ]);
  expect(api.writes[0]?.body).not.toHaveProperty('signature.guardian_id');
});

test('staff say whose signature is on the paper', async ({ page, context }) => {
  const api = await open(context, 'BRANCH_MANAGER', []);
  await page.goto(tabOf('console'));
  await page.getByRole('button', { name: 'إذن دواء جديد' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet.getByText('اختر ولي الأمر.')).toBeVisible();
  expect(api.writes).toEqual([]);
});

test('the manager approves the version that was read, from the approval queue', async ({
  page,
  context,
}) => {
  const api = await open(context, 'BRANCH_MANAGER');
  await page.goto('/console/approvals');
  const request = page.locator('main').getByRole('listitem').filter({ hasText: 'Augmentin' });
  await expect(request).toContainText('ليلى أحمد');
  await expect(request).toContainText('5 مل');
  await expect(request).toContainText('بين 12:00 و13:00');
  await expect(request).toContainText('بعد الأكل');
  api.answer = ({ method }) => {
    if (method === 'POST') api.data.medications = [];
    return undefined;
  };
  await request.getByRole('button', { name: 'الموافقة على Augmentin' }).click();
  await expect(page.getByText('تمت الموافقة على Augmentin')).toBeVisible();
  await expect(request).toHaveCount(0);
  expect(api.writes).toMatchObject([
    {
      path: `/children/${LAYLA}/medication-authorizations/${ID}/approve`,
      headers: { 'if-match': '"4"' },
    },
  ]);
});

test('a parent withdraws an approved permission with a reason, and cannot approve', async ({
  page,
  context,
}) => {
  const api = await open(context, 'PARENT', [
    augmentin({ status: 'APPROVED', is_effective: true }),
    augmentin({ id: ID.replace('d0001', 'd0002'), valid_from: day(-9), valid_until: day(-3) }),
  ]);
  await page.goto(tabOf('parent'));
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).last()).toContainText('انتهت مدته');
  await expect(cards(page).last().getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^الموافقة/ })).toHaveCount(0);
  await cards(page).first().getByRole('button', { name: 'إلغاء الإذن' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'إلغاء الإذن' }).click();
  await expect(sheet.getByText('اكتب السبب.')).toBeVisible();
  await sheet.getByLabel('السبب').fill('أوقفه الطبيب');
  await sheet.getByRole('button', { name: 'إلغاء الإذن' }).click();
  await expect(page.getByText('أُلغي إذن Augmentin')).toBeVisible();
  expect(api.writes).toMatchObject([{ body: { reason: 'أوقفه الطبيب' } }]);
});

test('a teacher reads the permissions and changes nothing', async ({ page, context }) => {
  await open(context, 'TEACHER');
  await page.goto(tabOf('teacher'));
  await expect(cards(page)).toHaveCount(1);
  await expect(page.getByRole('tabpanel').getByRole('button')).toHaveCount(0);
});

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: the permissions and their form are accessible on a phone`, async ({
    page,
    context,
  }) => {
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 390, height: 844 });
    await open(context, 'PARENT');
    await page.goto(tabOf('parent'));
    await expect(cards(page)).toHaveCount(1);
    const shot = async (name: string) => {
      await expectAccessible(page);
      if (process.env.KF_SHOTS) {
        await page.screenshot({
          path: `${process.env.KF_SHOTS}/medicine-${name}-${locale}.png`,
          fullPage: name === 'list',
        });
      }
    };
    await shot('list');
    await page.getByRole('button', { name: /^(إذن دواء جديد|New medicine permission)$/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await shot('form');
  });
}
