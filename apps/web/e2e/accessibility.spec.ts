/**
 * KF-S7-QA-003: the four critical flows (Design §13) with a keyboard alone, the order of
 * the tab key in Arabic, axe on every page of the navigation, and reduced motion.
 * No test here touches the mouse.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { dayIn } from '../lib/attendance/view';
import { accessFor, hrefFor, type Role } from '../lib/surfaces';
import { fakeActivities } from './activity-api';
import { LAYLA, OMAR, childId, fakeAttendance, inGateMode } from './attendance-api';
import { fakeBilling, issued } from './billing-api';
import { fakeChildren } from './children-api';
import { TIMEZONE, fakeReports, report, reportId } from './reports-api';
import { expectAccessible, signIn } from './support';

const PHONE = { width: 390, height: 844 };
const present = (one: typeof LAYLA) => ({
  ...one,
  today: {
    state: 'present' as const,
    last_event: {
      event_id: childId(900),
      direction: 'CHECK_IN' as const,
      occurred_at: new Date().toISOString(),
    },
  },
});

/** The element with the focus when nothing shows that it has it. A field lights up its frame. */
const hiddenFocus = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement;
    if (!at || at === document.body) return null;
    const lit = [at, at.parentElement!].some((element) => {
      const { outlineStyle, outlineWidth } = getComputedStyle(element);
      return outlineStyle !== 'none' && parseFloat(outlineWidth) > 0;
    });
    return lit ? null : at.outerHTML.slice(0, 300);
  });

/** Presses Tab until `target` has the focus. Fails when the way there is lost or too long. */
async function tabTo(page: Page, target: Locator, key: 'Tab' | 'Shift+Tab' = 'Tab') {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 60; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press(key);
    expect(await hiddenFocus(page)).toBeNull();
  }
  throw new Error('Tab never reached the target');
}
const press = async (page: Page, target: Locator, key = 'Enter') => {
  await tabTo(page, target);
  await page.keyboard.press(key);
};
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true });

test('check-in: a child with an alert, by keyboard', async ({ page, context }) => {
  await signIn(context, 'RECEPTIONIST');
  await inGateMode(context);
  const api = await fakeAttendance(context);
  await page.goto('/gate');
  await expect(page.getByRole('textbox', { name: 'اسم الطفل' })).toBeFocused();
  await expect(page.locator('header')).toContainText('فرع المعادي');
  await page.keyboard.type('عمر');
  await press(page, page.getByRole('listitem').getByRole('button').first());
  await press(page, page.getByRole('checkbox', { name: 'قرأت التنبيهات الصحية' }), 'Space');
  await press(page, button(page, 'تسجيل الحضور'));
  await expect(page.getByText('تم تسجيل حضور عمر خالد', { exact: true })).toBeVisible();
  // Ready for the next family without a touch.
  await expect(page.getByRole('textbox', { name: 'اسم الطفل' })).toBeFocused();
  expect(api.applied).toMatchObject([{ child_id: OMAR.id, direction: 'CHECK_IN' }]);
});

test('quick log: a meal, by keyboard', async ({ page, context }) => {
  await signIn(context, 'TEACHER');
  await page.setViewportSize(PHONE);
  const here = [present(LAYLA), present(OMAR)];
  await fakeAttendance(context, here);
  const api = await fakeActivities(context, here);
  await page.goto('/teacher');
  await press(page, page.getByRole('navigation').getByRole('link', { name: 'تسجيل' }));
  await expect(page).toHaveURL('/teacher/log');
  await press(page, page.locator('[data-child]', { hasText: 'ليلى أحمد' }));
  await press(page, button(page, 'معظمها'));
  await press(page, button(page, 'حفظ: ليلى أحمد'));
  await expect(page.getByRole('status').filter({ hasText: 'تم الحفظ' })).toBeVisible();
  await expect
    .poll(() => api.sent, { timeout: 15_000 })
    .toMatchObject([{ child_id: LAYLA.id, type: 'MEAL', payload: { amount_eaten: 'MOST' } }]);
});

test('report: read to the end, looked at and approved, by keyboard', async ({ page, context }) => {
  await signIn(context, 'TEACHER');
  await page.setViewportSize(PHONE);
  await fakeAttendance(context, [OMAR]);
  await fakeActivities(context, [OMAR]);
  const long = `${'كان يومًا جميلًا.\n'.repeat(60)}`;
  const api = await fakeReports(context, [
    report(1, OMAR, {
      date: dayIn(TIMEZONE, Date.now()),
      classroom_id: OMAR.classroom_id ?? '',
      content: { ar: long, en: null },
    }),
  ]);
  await page.goto('/teacher/reports');
  await press(page, page.getByRole('main').getByRole('link', { name: /عمر خالد/ }));
  await expect(page).toHaveURL(`/teacher/reports/${reportId(1)}`);
  const next = button(page, 'معاينة ثم اعتماد');
  await expect(next).toBeDisabled();
  // Somebody who reads with a keyboard moves on through the page until it ends.
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(next).toBeEnabled({ timeout: 100 });
  }).toPass({ timeout: 10_000 });
  await press(page, next);
  const sheet = page.getByRole('dialog', { name: 'هكذا يراه ولي الأمر' });
  await expect(sheet).toBeVisible();
  // The dialog keeps the focus to itself.
  for (let n = 0; n < 8; n += 1) {
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(
        () =>
          document.activeElement === document.body ||
          !!document.activeElement?.closest('dialog,[role=dialog]'),
      ),
    ).toBe(true);
  }
  await press(page, sheet.getByRole('button', { name: 'اعتماد ونشر' }));
  await expect(page).toHaveURL('/teacher/reports');
  expect(api.published()).toHaveLength(1);
});

test('payment: a guardian found, the receipt read and recorded, by keyboard', async ({
  page,
  context,
}) => {
  await signIn(context, 'ACCOUNTANT');
  const api = await fakeBilling(context, { invoices: [issued(1)] });
  await page.goto('/console/record-payment');
  await tabTo(page, page.getByLabel('البحث عن ولي أمر مسجل'));
  await page.keyboard.type('منى');
  await press(page, button(page, /منى سالم/));
  await expect(page.getByRole('heading', { name: 'منى سالم' })).toBeFocused();
  await tabTo(page, page.getByLabel('المبلغ'));
  await page.keyboard.type('100');
  await tabTo(page, page.getByLabel('طريقة الدفع'));
  await page.keyboard.press('ArrowDown');
  await expect(page.getByLabel('طريقة الدفع')).toHaveValue('BANK_TRANSFER');
  await page.keyboard.press('ArrowUp');
  await press(page, button(page, 'مراجعة الإيصال'));
  const receipt = page.getByRole('dialog', { name: 'الإيصال قبل التسجيل' });
  await press(page, receipt.getByRole('button', { name: 'تسجيل الدفعة' }));
  await expect(page).toHaveURL(/\/console\/payments\//);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('REC-');
  expect(api.writes).toHaveLength(1);
});

test('in Arabic the tab key goes right to left, line by line', async ({ page, context }) => {
  await signIn(context, 'ACCOUNTANT');
  await fakeBilling(context, { invoices: [issued(1)] });
  await page.goto('/console/record-payment');
  await expect(page.getByLabel('البحث عن ولي أمر مسجل')).toBeVisible();
  const seen: { x: number; y: number; area: string }[] = [];
  for (let n = 0; n < 40; n += 1) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element || element === document.body) return null;
      const box = element.getBoundingClientRect();
      const area = element.closest('aside,header,main')?.tagName ?? '';
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, area };
    });
    if (!at) break;
    seen.push(at);
  }
  const header = seen.filter(({ area }) => area === 'HEADER');
  expect(header.length).toBeGreaterThan(1);
  for (const [n, at] of header.slice(1).entries()) expect(at.x).toBeLessThan(header[n]!.x);
  const side = seen.filter(({ area }) => area === 'ASIDE');
  for (const [n, at] of side.slice(1).entries()) expect(at.y).toBeGreaterThan(side[n]!.y);
});

const ROLES: readonly Role[] = [
  'OWNER',
  'BRANCH_MANAGER',
  'ACCOUNTANT',
  'RECEPTIONIST',
  'TEACHER',
  'PARENT',
  'SUPER_ADMIN',
];
const surfaceOf = (role: Role) =>
  (({ TEACHER: 'teacher', PARENT: 'parent', SUPER_ADMIN: 'platform' }) as const)[
    role as 'TEACHER'
  ] ?? 'console';

/** Pages with data are checked in their own specs. Here nothing is left out. */
for (const role of ROLES) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`${role}: every page of the navigation passes axe (${colorScheme})`, async ({
      page,
      context,
    }) => {
      test.slow();
      await page.emulateMedia({ colorScheme });
      await signIn(context, role);
      await fakeChildren(context);
      const entry = accessFor([role], surfaceOf(role))!;
      for (const section of [...entry.primary, ...entry.secondary, ...entry.actions]) {
        await page.goto(hrefFor(entry, section));
        await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
        await expect(page.locator('main .animate-skeleton')).toHaveCount(0);
        await expectAccessible(page);
      }
    });
  }
}

test('with reduced motion nothing on the page moves', async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(context, 'TEACHER');
  await fakeAttendance(context, [OMAR]);
  await page.goto('/teacher');
  // Every class that animates in the product, on one page.
  const running = await page.evaluate(() => {
    const names = ['animate-skeleton', 'animate-spin', 'transition-colors'];
    return names.map((name) => {
      const element = document.createElement('div');
      element.className = name;
      document.body.append(element);
      const style = getComputedStyle(element);
      return [
        style.animationName,
        name.startsWith('transition') ? style.transitionProperty : 'opacity',
      ];
    });
  });
  expect(running).toEqual(running.map(() => ['none', 'opacity']));
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});
