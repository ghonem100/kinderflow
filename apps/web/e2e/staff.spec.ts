/** Staff accounts for the owner and the branch manager (KF-S1-IAM-005, -006; DISC-015). */
import { expect, test } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { HODA, NASR, NEW, SAMEH, SPARROWS, fakePlaces } from './places-api';
import { USER_ID, expectAccessible, signIn } from './support';

test('an owner invites a teacher, who needs a classroom', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  const api = await fakePlaces(context);
  await page.goto('/console/staff');
  await page.getByRole('button', { name: 'دعوة موظف' }).click();
  const sheet = page.getByRole('dialog', { name: 'دعوة موظف' });
  await sheet.getByLabel('الاسم الكامل').fill('كريم فؤاد');
  await sheet.getByLabel('البريد الإلكتروني').fill('hoda@example.com');
  await expect(sheet.getByLabel('الفصل')).toHaveCount(0);
  await sheet.getByLabel('الدور').selectOption('TEACHER');
  await sheet.getByRole('button', { name: 'إرسال الدعوة' }).click();
  await expect(sheet.getByLabel('الفصل')).toBeFocused();
  expect(api.writes).toEqual([]);
  await sheet.getByLabel('الفصل').selectOption(SPARROWS);
  await sheet.getByRole('button', { name: 'إرسال الدعوة' }).click();
  // The address belongs to a colleague.
  await expect(sheet.getByRole('alert')).toContainText('يوجد حساب بهذا البريد');
  await sheet.getByLabel('البريد الإلكتروني').fill('karim@example.com');
  await sheet.getByRole('button', { name: 'إرسال الدعوة' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'كريم فؤاد' })).toBeVisible();
  expect(api.writes.at(-1)?.body).toEqual({
    display_name: 'كريم فؤاد',
    email: 'karim@example.com',
    role: 'TEACHER',
    classroom_id: SPARROWS,
    locale: 'ar',
  });
});

test('the list is filtered by name, role and state', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  await fakePlaces(context);
  await page.goto('/console/staff');
  const rows = page.getByRole('table').getByRole('row');
  await expect(rows).toHaveCount(5);
  await expect(rows.filter({ hasText: 'هدى سمير' })).toContainText('العصافير، مدينة نصر');
  await expect(rows.filter({ hasText: 'سارة نبيل' })).toContainText('لا توجد دعوة سارية');
  await page.getByLabel('الدور').selectOption('ACCOUNTANT');
  await expect(rows).toHaveCount(2);
  await page.getByLabel('البحث بالاسم أو البريد').fill('hoda');
  await expect(page.getByText('لا أحد بهذه الفلاتر.')).toBeVisible();
  await page.getByRole('button', { name: 'مسح البحث والفلاتر' }).click();
  await expect(rows).toHaveCount(5);
});

test('an owner changes roles, ends a session and deactivates an account', async ({
  page,
  context,
}) => {
  await signIn(context, 'OWNER');
  const api = await fakePlaces(context);
  await page.goto(`/console/staff/${SAMEH}`);
  await page.getByRole('button', { name: 'حذف: محاسب' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'حذف' }).click();
  await expect(page.getByRole('button', { name: 'حذف: محاسب' })).toHaveCount(0);

  await page.getByRole('button', { name: 'إضافة دور' }).click();
  const sheet = page.getByRole('dialog', { name: 'إضافة دور' });
  await sheet.getByLabel('الدور').selectOption('RECEPTIONIST');
  await sheet.getByLabel('الفرع').selectOption(NASR);
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet).toHaveCount(0);
  expect(api.writes.at(-1)).toMatchObject({
    path: `/users/${SAMEH}/roles`,
    body: { role: 'RECEPTIONIST', branch_id: NASR },
  });
  await expect(page.getByRole('main')).toContainText('موظف استقبال');

  await page.getByRole('button', { name: /إنهاء الجلسة/ }).click();
  await expect(page.getByText('لم يُسجَّل الدخول على أي جهاز.')).toBeVisible();

  await page.getByRole('button', { name: 'تعطيل الحساب' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'تعطيل الحساب' }).click();
  await expect(page.getByRole('button', { name: 'إعادة التفعيل' })).toBeVisible();
});

test('nobody can lock themselves out by accident', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  await fakePlaces(context);
  await page.goto(`/console/staff/${USER_ID}`);
  await expect(page.getByRole('button', { name: 'تعديل', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'تعطيل الحساب' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^حذف/ })).toHaveCount(0);
});

test('an invitation that ran out is sent again with the same role', async ({ page, context }) => {
  await signIn(context, 'BRANCH_MANAGER');
  const api = await fakePlaces(context, { manager: true });
  await page.goto(`/console/staff/${NEW}`);
  await page.getByRole('button', { name: 'إرسال الدعوة من جديد' }).click();
  await expect(page.getByText('لم تُقبل الدعوة بعد', { exact: false })).toBeVisible();
  expect(api.writes).toEqual([
    {
      method: 'POST',
      path: '/users/invite',
      body: {
        email: 'sara@example.com',
        display_name: 'سارة نبيل',
        role: 'RECEPTIONIST',
        branch_id: NASR,
      },
    },
  ]);
});

test('a manager manages teachers, and only sees who is above them', async ({ page, context }) => {
  await signIn(context, 'BRANCH_MANAGER');
  await fakePlaces(context, { manager: true });
  await page.goto(`/console/staff/${HODA}`);
  await expect(page.getByRole('button', { name: 'تعديل', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'الأجهزة المسجل دخولها' })).toBeVisible();
  // RBAC §3: a manager neither deactivates an account nor takes a role away.
  await expect(page.getByRole('button', { name: 'تعطيل الحساب' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^حذف/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'إضافة دور' }).click();
  await expect(page.getByRole('dialog').getByLabel('الدور').locator('option')).toHaveCount(3);

  await page.goto(`/console/staff/${SAMEH}`);
  await expect(page.getByRole('heading', { name: 'سامح علي' })).toBeVisible();
  await expect(page.getByText('محاسب')).toBeVisible();
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'الأجهزة المسجل دخولها' })).toHaveCount(0);
});

test('the owner sees the plan and its use, without a price', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  await fakePlaces(context);
  await page.goto('/console/subscription');
  await expect(page.getByRole('main')).toContainText('متوسطة');
  await expect(page.getByRole('meter', { name: /الأطفال/ })).toHaveAttribute('aria-valuenow', '95');
  await expect(page.getByText('اقتربت من حد الباقة.')).toHaveCount(1);
  await expect(page.getByRole('main')).toContainText(/3\u2069 غ\.ب من \u206650\u2069 غ\.ب/);
  await expect(page.getByRole('main')).toContainText(/1,200\u2069، بلا حد/);
  await expect(page.getByRole('main')).not.toContainText('ج.م');
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
});

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: staff and the subscription are accessible`, async ({ page, context }) => {
    test.slow();
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    await signIn(context, 'OWNER');
    await fakePlaces(context);
    for (const [name, path] of [
      ['staff', '/console/staff'],
      ['staff-member', `/console/staff/${SAMEH}`],
      ['staff-invited', `/console/staff/${NEW}`],
      ['subscription', '/console/subscription'],
      ['invite', '/console/staff'],
    ] as const) {
      await page.setViewportSize({ width: 1280, height: 844 });
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.locator('main .animate-skeleton')).toHaveCount(0);
      if (name === 'invite') {
        await page.getByRole('button', { name: /دعوة موظف|Invite staff/ }).click();
        await page.locator('select[name="/role"]').selectOption('TEACHER');
      }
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
