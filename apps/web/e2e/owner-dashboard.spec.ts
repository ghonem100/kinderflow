/** KF-S7-FE-001: the owner's first page, its charts and the pages behind its figures. */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { analyticsAnswer } from './analytics-api';
import { BRANCH, defaults, fakeChildren } from './children-api';
import { expectAccessible, problem, signIn } from './support';

type Options = Parameters<typeof analyticsAnswer>[1];

async function fakeOwner(
  context: BrowserContext,
  options: Options = {},
  role: 'OWNER' | 'BRANCH_MANAGER' = 'OWNER',
) {
  await signIn(context, role);
  return fakeChildren(context, defaults(), (call) => {
    if (call.path === '/ai/usage') {
      return {
        json: {
          data: {
            tokens_daily_limit: 200_000,
            tokens_used_today: 48_000,
            resets_at: '2026-12-21T00:00:00Z',
            days: [],
          },
        },
      };
    }
    return analyticsAnswer(call, options);
  });
}

const chart = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const figures = (page: Page) => chart(page, 'المؤشرات').getByRole('listitem');

test('every figure has its change, its target and a page behind it', async ({ page, context }) => {
  await fakeOwner(context);
  await page.goto('/console');
  await expect(figures(page)).toHaveCount(6);
  await expect(page.getByText(/حُسبت الأرقام منذ/)).toBeVisible();
  const card = (name: string) => figures(page).filter({ hasText: name });
  await expect(card('الإشغال')).toContainText(/زيادة \u2066?2\.2\u2069? نقطة/);
  await expect(card('الإشغال')).toContainText('المستهدف');
  await expect(card('نسبة التحصيل')).toContainText('بلا تغيير');
  await expect(card('متابعة الأهل')).toContainText('لا توجد مقارنة');
  // More overdue money is bad news, although it is "more".
  await expect(card('متأخرات السداد').getByText(/زيادة/)).toHaveClass(/text-danger/);

  for (const [name, address] of [
    ['الإشغال', /\/console\/analytics#occupancy$/],
    ['الحضور', /\/console\/analytics#attendance$/],
    ['الإيرادات', /\/console\/analytics#revenue$/],
    ['نسبة التحصيل', /\/console\/invoices\?cycle=\d{4}-\d{2}$/],
    ['متأخرات السداد', /\/console\/aging$/],
    ['متابعة الأهل للتقارير', /\/console\/analytics#engagement$/],
  ] as const) {
    await expect(figures(page).getByRole('link', { name, exact: true })).toHaveAttribute(
      'href',
      address,
    );
  }
});

test('an alert says what is wrong and leads to the list that solves it', async ({
  page,
  context,
}) => {
  await fakeOwner(context);
  await page.goto('/console');
  const alerts = chart(page, 'يحتاج انتباهك').getByRole('listitem');
  await expect(alerts.first()).toContainText('مدينة نصر');
  await expect(alerts.first()).toContainText('حادث خطير واحد');
  await expect(alerts.first().getByRole('link')).toHaveAttribute(
    'href',
    '/console/incidents?tab=unconfirmed',
  );
  await expect(alerts.nth(1)).toContainText('12,500');
  await alerts.nth(1).getByRole('link').click();
  await expect(page).toHaveURL('/console/invoices?bucket=days_31_60');
});

test('every chart is also a table, and answers to the arrow keys', async ({ page, context }) => {
  await fakeOwner(context);
  await page.goto('/console');
  const revenue = chart(page, 'الإيرادات والتحصيل');
  const plot = revenue.getByRole('img');
  await expect(plot).toHaveAccessibleName(/صدر .* وحُصّل/);
  await plot.focus();
  await page.keyboard.press('End');
  const said = revenue.getByRole('status');
  const last = await said.textContent();
  // The names under the axis run the same way as the lines.
  const months = revenue.locator('[aria-hidden] > div > span');
  const [oldest, newest] = [await months.first().boundingBox(), await months.last().boundingBox()];
  expect(oldest!.x).toBeLessThan(newest!.x);
  // Time runs from left to right in Arabic too (UXD-01), so the left arrow goes back.
  await page.keyboard.press('ArrowLeft');
  await expect(said).not.toHaveText(last ?? '');
  await page.keyboard.press('Escape');
  await expect(said).toHaveCount(0);

  for (const [name, rows] of [
    ['الإيرادات والتحصيل', 13],
    ['الإشغال حسب الفرع', 3],
  ] as const) {
    await chart(page, name)
      .getByRole('button', { name: /عرض كجدول/ })
      .click();
    await expect(chart(page, name).getByRole('row')).toHaveCount(rows);
  }
  await chart(page, 'الحضور يومًا بيوم')
    .getByRole('button', { name: /عرض كجدول/ })
    .click();
  await expect(chart(page, 'الحضور يومًا بيوم').getByRole('table')).toBeVisible();
  // The balances by age are a table to begin with.
  await expect(
    page.getByRole('table', { name: 'المبالغ غير المسددة حسب العمر' }).getByRole('row'),
  ).toHaveCount(6);
  await expectAccessible(page);
});

test('branches can be put in order, and one of them chosen', async ({ page, context }) => {
  const api = await fakeOwner(context);
  await page.goto('/console');
  const table = page.getByRole('table', { name: 'مقارنة الفروع' });
  const first = table.getByRole('row').nth(1);
  await expect(first).toContainText('المعادي');
  await table.getByRole('button', { name: 'الإشغال' }).click();
  await expect(table.getByRole('columnheader', { name: 'الإشغال' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  await expect(first).toContainText('مدينة نصر');
  await table.getByRole('link', { name: 'مدينة نصر' }).click();
  await expect(page).toHaveURL(`/console?branch=${BRANCH}`);
  await expect(page.getByLabel('الفرع', { exact: true })).toHaveValue(BRANCH);
  await expect(table).toHaveCount(0);
  await page.getByLabel('الفترة').selectOption('lastMonth');
  await expect
    .poll(() => {
      const query = api.calls.filter(({ path }) => path === '/analytics/overview').at(-1)?.query;
      return [query?.get('filter[branch_id]'), query?.get('filter[from]')?.slice(8)];
    })
    .toEqual([BRANCH, '01']);
  // The choice goes along to the page behind a figure.
  await figures(page).getByRole('link', { name: 'الحضور', exact: true }).click();
  await expect(page).toHaveURL(`/console/analytics?range=lastMonth&branch=${BRANCH}#attendance`);
  await expect(page.getByLabel('الفترة')).toHaveValue('lastMonth');
});

test('figures that were never counted, and an answer that fails, say so', async ({
  page,
  context,
}) => {
  const api = await fakeOwner(context, { projectedAt: null, alerts: [] });
  await page.goto('/console');
  await expect(page.getByText('لم تُحسب الأرقام بعد')).toBeVisible();
  await expect(chart(page, 'يحتاج انتباهك')).toHaveCount(0);
  const before = api.answer;
  api.answer = (call) =>
    call.path === '/analytics/overview' ? problem(403, 'PERMISSION_DENIED') : before(call);
  await page.reload();
  await expect(page.locator('main').getByRole('alert')).toContainText('trace-from-server');
});

test('a branch manager gets the figures of the branches, and nothing about money', async ({
  page,
  context,
}) => {
  const api = await fakeOwner(context, { money: false }, 'BRANCH_MANAGER');
  await page.goto('/console');
  await expect(figures(page)).toHaveCount(3);
  await expect(page.getByRole('table', { name: 'مقارنة الفروع' })).not.toContainText('ج.م');
  await figures(page).getByRole('link', { name: 'الحضور', exact: true }).click();
  await expect(chart(page, 'الحضور يومًا بيوم').getByRole('img')).toBeVisible();
  await expect(chart(page, 'الإيرادات والتحصيل')).toHaveCount(0);
  await expectAccessible(page);
  expect(api.calls.filter(({ path }) => /revenue-trends|aging/.test(path))).toEqual([]);
});

test('the owner changes a target and switches an alert off', async ({ page, context }) => {
  const api = await fakeOwner(context);
  const before = api.answer;
  api.answer = (call) =>
    call.path === '/settings'
      ? {
          json: {
            data: {
              version: 4,
              analytics: {
                occupancy_target_bp: 8_500,
                collection_target_bp: 9_500,
                engagement_target_bp: 7_000,
                occupancy_drop_bp: 500,
                overdue_days: 30,
                overdue_count: 1,
                incident_hours: 24,
                alerts_off: [],
              },
            },
          },
        }
      : before(call);
  await page.goto('/console/settings');
  const card = page.getByRole('region', { name: 'المستهدفات والتنبيهات' });
  await card.getByLabel('التحصيل المستهدف').fill('120');
  await card.getByRole('button', { name: 'حفظ' }).click();
  await expect(card.getByLabel('التحصيل المستهدف')).toHaveAttribute('aria-invalid', 'true');
  await expectAccessible(page);
  await card.getByLabel('التحصيل المستهدف').fill('92.5');
  await card.getByLabel('عمر الفواتير المتأخرة').selectOption('60');
  await card.getByLabel('انخفاض الإشغال', { exact: true }).uncheck();
  await card.getByRole('button', { name: 'حفظ' }).click();
  await expect.poll(() => api.writes.length).toBe(1);
  expect(api.writes[0]?.headers['if-match']).toContain('4');
  expect(api.writes[0]?.body).toEqual({
    analytics: {
      occupancy_target_bp: 8_500,
      collection_target_bp: 9_250,
      engagement_target_bp: 7_000,
      occupancy_drop_bp: 500,
      overdue_days: 60,
      overdue_count: 1,
      incident_hours: 24,
      alerts_off: ['occupancy_drop'],
    },
  });
});

/** The budget of Design §10 is for the page and its answers. The stand-in answers at once. */
test('the dashboard is drawn within its budget', async ({ page, context }) => {
  await fakeOwner(context);
  await page.goto('/console');
  await expect(figures(page)).toHaveCount(6);
  await page.reload();
  await expect(chart(page, 'الإيرادات والتحصيل').getByRole('img')).toBeVisible();
  await expect(chart(page, 'الحضور يومًا بيوم').getByRole('img')).toBeVisible();
  const elapsed = await page.evaluate(() => performance.now());
  test.info().annotations.push({ type: 'ms', description: String(Math.round(elapsed)) });
  expect(elapsed).toBeLessThan(1_500);
});

for (const locale of ['ar', 'en'] as const) {
  for (const width of [390, 1280]) {
    for (const theme of ['light', 'dark'] as const) {
      test(`${locale} ${theme}: both pages fit ${width}px`, async ({ page, context }) => {
        await context.addCookies([
          { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
        ]);
        await page.emulateMedia({ colorScheme: theme });
        await page.setViewportSize({ width, height: 844 });
        await fakeOwner(context);
        for (const [name, path] of [
          ['dashboard', '/console'],
          ['analytics', '/console/analytics?range=days90'],
        ] as const) {
          await page.goto(path);
          await expect(page.getByRole('img').first()).toBeVisible();
          await expect(page.locator('main .animate-skeleton')).toHaveCount(0);
          await expectAccessible(page);
          if (process.env.KF_SHOTS) {
            await page.screenshot({
              path: `${process.env.KF_SHOTS}/owner-${name}-${width}-${locale}-${theme}.png`,
              fullPage: true,
            });
          }
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          expect(overflow).toBe(0);
        }
      });
    }
  }
}
