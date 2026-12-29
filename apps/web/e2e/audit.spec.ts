/** KF-S7-FE-002: the audit log on screen, read only and by role. */
import type { components } from '@kf/contracts';
import { expect, test, type BrowserContext } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import type { Role } from '../lib/surfaces';
import { BRANCH, LAYLA, fakeChildren } from './children-api';
import { expectAccessible, signIn } from './support';

type Entry = components['schemas']['AuditEntry'];
const id = (n: number) => `0198f2c4-7d1e-7abc-8def-0000005a0${String(n).padStart(3, '0')}`;
const HODA = { id: id(900), display_name: 'هدى سمير' };

const entry = (n: number, more: Partial<Entry> = {}): Entry => ({
  id: id(n),
  occurred_at: '2026-12-20T05:42:00Z',
  action: 'SEC-DATA-003',
  actor: HODA,
  entity_type: 'children',
  entity_id: LAYLA,
  branch_id: BRANCH,
  changes: {
    status: { before: 'ENROLLED', after: 'WITHDRAWN' },
    date_of_birth: { changed: true },
  },
  ip: '10.0.0.7',
  trace_id: 'trace-of-entry',
  break_glass_id: null,
  ...more,
});

const ENTRIES = [
  entry(1),
  entry(2, {
    action: 'SEC-FIN-002',
    entity_type: 'payments',
    entity_id: id(50),
    changes: {},
  }),
  entry(3, {
    action: 'SEC-PLAT-001',
    actor: { id: id(901), display_name: null },
    entity_type: null,
    entity_id: null,
    branch_id: null,
    changes: {},
  }),
  // Newer than this page: shown by its code.
  entry(4, { action: 'SOMETHING-NEW', actor: null, entity_type: 'new_things', changes: {} }),
];

async function fakeAudit(context: BrowserContext, role: Role, entries = ENTRIES) {
  await signIn(context, role);
  const api = await fakeChildren(context);
  api.answer = ({ path, query }) => {
    if (path === '/users') {
      return { json: { data: [HODA], meta: { limit: 100, next_cursor: null } } };
    }
    if (path !== '/audit-log') return undefined;
    const kind = query.get('filter[entity_type]');
    const actor = query.get('filter[actor_id]');
    const found = entries.filter(
      (row) => (!kind || row.entity_type === kind) && (!actor || row.actor?.id === actor),
    );
    const start = query.get('cursor') ? 2 : 0;
    const next = !kind && !actor && start === 0 && found.length > 2 ? 'next' : null;
    return {
      json: {
        data: next ? found.slice(0, 2) : found.slice(start),
        meta: { limit: 25, next_cursor: next },
      },
    };
  };
  return { api, reads: () => api.calls.filter(({ path }) => path === '/audit-log') };
}

test('an owner reads who did what, and nothing on the page can change it', async ({
  page,
  context,
}) => {
  const { api, reads } = await fakeAudit(context, 'OWNER');
  await page.goto('/console/audit');
  const table = page.getByRole('table', { name: 'سجل التدقيق' });
  await expect(table.getByRole('row')).toHaveCount(3);
  const first = table.getByRole('row').nth(1);
  await expect(first).toContainText('تعديل بيانات طفل أو ولي أمر');
  await expect(first).toContainText('هدى سمير');
  await expect(first).toContainText('07:42');
  await first.getByText('التفاصيل').last().click();
  await expect(first).toContainText('ENROLLED');
  await expect(first).toContainText('trace-of-entry');
  await expect(first.getByRole('link', { name: 'فتح السجل' })).toHaveAttribute(
    'href',
    `/console/children/${LAYLA}`,
  );
  await expectAccessible(page);

  await page.getByRole('button', { name: 'عرض المزيد' }).click();
  await expect(table.getByRole('row')).toHaveCount(5);
  await expect(table.getByRole('row').nth(3)).toContainText('فريق المنصة');
  await expect(table.getByRole('row').nth(4)).toContainText('SOMETHING-NEW');
  await expect(table.getByRole('button')).toHaveCount(0);

  // Reading is recorded, so coming back to the window must not read again.
  const before = reads().length;
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(300);
  expect(reads()).toHaveLength(before);
  expect(api.writes).toEqual([]);
});

test('the filters are sent, kept in the address and checked', async ({ page, context }) => {
  const { reads } = await fakeAudit(context, 'OWNER');
  await page.goto('/console/audit');
  const table = page.getByRole('table', { name: 'سجل التدقيق' });
  await page.getByLabel('عن', { exact: true }).selectOption('payments');
  await expect(table.getByRole('row')).toHaveCount(2);
  await page.getByLabel('الشخص').selectOption('هدى سمير');
  await page.getByLabel('من يوم').fill('2026-12-01');
  await page.getByLabel('إلى يوم').fill('2026-12-20');
  await expect
    .poll(() => Object.fromEntries(reads().at(-1)?.query ?? []))
    .toMatchObject({
      'filter[entity_type]': 'payments',
      'filter[actor_id]': HODA.id,
      // Both days in Cairo, and the second one whole.
      'filter[range]': '2026-11-30T22:00:00.000Z/2026-12-20T22:00:00.000Z',
    });
  await page.reload();
  await expect(page.getByLabel('عن', { exact: true })).toHaveValue('payments');
  await expect(table.getByRole('row')).toHaveCount(2);

  const before = reads().length;
  await page.getByLabel('من يوم').fill('2026-12-25');
  await expect(page.getByText('تاريخ البداية بعد تاريخ النهاية.')).toBeVisible();
  expect(reads()).toHaveLength(before);
  await page.getByRole('button', { name: 'مسح التصفية' }).click();
  await expect(table.getByRole('row')).toHaveCount(3);
});

test('each role filters by what its part of the log holds', async ({ browser }) => {
  for (const [role, has, hasNot] of [
    ['BRANCH_MANAGER', 'children', 'payments'],
    ['ACCOUNTANT', 'payments', 'children'],
  ] as const) {
    const context = await browser.newContext();
    await fakeAudit(context, role);
    const page = await context.newPage();
    await page.goto('/console/audit');
    const about = page.getByLabel('عن', { exact: true });
    await expect(about.locator(`option[value=${has}]`)).toHaveCount(1);
    await expect(about.locator(`option[value=${hasNot}]`)).toHaveCount(0);
    await expect(page.getByLabel('الشخص')).toHaveCount(role === 'ACCOUNTANT' ? 0 : 1);
    await context.close();
  }
});

test('nobody else has the page', async ({ page, context }) => {
  await fakeAudit(context, 'RECEPTIONIST');
  expect((await page.goto('/console/audit'))?.status()).toBe(404);
});

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: the log fits a phone and a desktop`, async ({ page, context }) => {
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    await fakeAudit(context, 'OWNER');
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/console/audit');
      await expect(page.getByRole('table')).toBeVisible();
      await page.locator('main details summary').first().click();
      await expectAccessible(page);
      if (process.env.KF_SHOTS) {
        await page.screenshot({ path: `${process.env.KF_SHOTS}/audit-${width}-${locale}.png` });
      }
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBe(0);
    }
  });
}
