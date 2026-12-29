/** KF-S5-NOTIF-003: the notification center of everyone who has one. */
import { expect, test } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import type { Role } from '../lib/surfaces';
import { LAYLA } from './children-api';
import { fakeInbox, notice } from './inbox-api';
import { expectAccessible, signIn } from './support';

const DAY_MS = 86_400_000;
const child = { id: LAYLA, name: { ar: 'ليلى أحمد', en: 'Layla Ahmed' } };
const alert = (n: number, more = {}) =>
  notice(n, { type: 'UnauthorizedPickupAttempted', category: 'SAFETY', child, ...more });

for (const [role, surface] of [
  ['BRANCH_MANAGER', 'console'],
  ['TEACHER', 'teacher'],
  ['PARENT', 'parent'],
] as const satisfies readonly (readonly [Role, string])[]) {
  test(`${role}: a safety alert stays on top until the person says that they saw it`, async ({
    page,
    context,
  }) => {
    await signIn(context, role);
    const api = await fakeInbox(context, [notice(1, { child }), alert(2), notice(3, { child })]);
    await page.goto(`/${surface}`);
    await page
      .getByRole('link', { name: /إشعارات جديدة/ })
      .first()
      .click();
    await expect(page).toHaveURL(`/${surface}/inbox`);
    const pinned = page.getByRole('region', { name: 'تنبيهات السلامة' });
    await expect(pinned.getByRole('listitem')).toHaveCount(1);
    await expect(pinned).toContainText('حاول شخص غير مصرح له استلام ليلى أحمد');
    // Opening the page read the other two, in one call.
    await expect.poll(() => api.marked).toEqual([[notice(1, {}).id, notice(3, {}).id]]);
    await page.reload();
    await expect(pinned.getByRole('listitem')).toHaveCount(1);
    await expectAccessible(page);

    await pinned.getByRole('button', { name: 'اطّلعت على التنبيه' }).click();
    await expect(pinned).toHaveCount(0);
    expect(api.acknowledged).toEqual([alert(2).id]);
    await expect(page.getByRole('heading', { name: 'الإشعارات', level: 1 })).toBeFocused();
    await expect(page.getByRole('region', { name: 'اليوم' }).getByRole('listitem')).toHaveCount(3);
  });
}

test('an alert that is pages away is pinned too', async ({ page, context }) => {
  await signIn(context, 'PARENT');
  const many = Array.from({ length: 30 }, (_, index) =>
    notice(index + 1, { child, read_at: new Date().toISOString() }),
  );
  await fakeInbox(context, [...many, alert(99)]);
  await page.goto('/parent/inbox');
  await expect(page.getByRole('region', { name: 'تنبيهات السلامة' })).toBeVisible();
});

test('the list is grouped by day, and an unknown event has a general text', async ({
  page,
  context,
}) => {
  await signIn(context, 'OWNER');
  await fakeInbox(context, [
    notice(1, { type: 'DataExported', category: 'REPORTS' }),
    notice(2, { type: 'SomethingNew' }),
    notice(3, { child, created_at: new Date(Date.now() - DAY_MS).toISOString() }),
    notice(4, { child, created_at: '2026-01-05T09:00:00Z' }),
  ]);
  await page.goto('/console/inbox');
  const main = page.locator('main');
  await expect(main.getByRole('heading', { level: 2 })).toHaveText([
    'اليوم',
    'أمس',
    /5\D* يناير \D*2026/,
  ]);
  await expect(main.getByRole('listitem').nth(0)).toContainText(
    'صُدّرت بيانات من الحضانة إلى ملف.',
  );
  await expect(main.getByRole('listitem').nth(1)).toContainText('لديك إشعار جديد من الحضانة.');
  await expect(main.getByRole('listitem').nth(2).getByRole('link')).toHaveAttribute(
    'href',
    `/console/children/${LAYLA}`,
  );
});

test('an overdue invoice and its reminder read apart, and open the invoice', async ({
  page,
  context,
}) => {
  await signIn(context, 'PARENT');
  const invoice_id = '01a2c10f-df2d-7f29-aea3-7022a2b063f5';
  const about = { type: 'InvoiceOverdue', category: 'BILLING', child } as const;
  await fakeInbox(context, [
    notice(1, { ...about, data: { invoice_id, is_reminder: true, days_overdue: 3 } }),
    notice(2, { ...about, data: { invoice_id, is_reminder: false, days_overdue: 1 } }),
  ]);
  await page.goto('/parent/inbox');
  const rows = page.locator('main').getByRole('listitem');
  await expect(rows.nth(0)).toContainText('تذكير بفاتورة لم تُسدد');
  await expect(rows.nth(1)).toContainText('فاتورة تجاوزت موعد سدادها');
  await expect(rows.nth(0).getByRole('link')).toHaveAttribute(
    'href',
    `/parent/invoices/${invoice_id}`,
  );
});

test('an alert whose confirmation failed stays, and says so', async ({ page, context }) => {
  await signIn(context, 'PARENT');
  await fakeInbox(context, [alert(1)]);
  await page.goto('/parent/inbox');
  await context.route('**/api/v1/notifications/*/acknowledge', (route) =>
    route.fulfill({ status: 503 }),
  );
  await page.getByRole('button', { name: 'اطّلعت على التنبيه' }).click();
  const pinned = page.getByRole('region', { name: 'تنبيهات السلامة' });
  await expect(pinned.getByRole('alert')).toBeVisible();
  await expect(pinned.getByRole('listitem')).toHaveCount(1);
});

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: the inbox is accessible on a phone`, async ({ page, context }) => {
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(context, 'TEACHER');
    await fakeInbox(context, [alert(1), notice(2, { child }), notice(3, { child })]);
    await page.goto('/teacher/inbox');
    await expect(page.getByRole('listitem').filter({ hasText: /ليلى|Layla/ })).toHaveCount(3);
    await expectAccessible(page);
    if (process.env.KF_SHOTS) {
      await page.screenshot({ path: `${process.env.KF_SHOTS}/inbox-${locale}.png` });
    }
  });
}
