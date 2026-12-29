/** KF-S7-FE-002: files of the nursery's data, and of its audit log. */
import type { components } from '@kf/contracts';
import { expect, test, type BrowserContext } from '@playwright/test';
import { defaults, fakeChildren } from './children-api';
import { expectAccessible, problem, signIn } from './support';

type Schemas = components['schemas'];
const id = (n: number) => `0198f2c4-7d1e-7abc-8def-0000007a0${String(n).padStart(3, '0')}`;

const file = (n: number, more: Partial<Schemas['DataExport']> = {}): Schemas['DataExport'] => ({
  id: id(n),
  kind: 'attendance',
  format: 'xlsx',
  from: '2026-12-01',
  to: '2026-12-20',
  branch_id: null,
  status: 'ready',
  rows: 1240,
  requested_by: { id: id(90), name: 'منى سالم' },
  requested_at: '2026-12-20T08:00:00Z',
  expires_at: '2026-12-21T08:00:00Z',
  media_id: id(70),
  ...more,
});

async function fakeOwner(context: BrowserContext) {
  await signIn(context, 'OWNER');
  const files = [file(1), file(2, { kind: 'invoices', media_id: null })];
  const api = await fakeChildren(context, defaults(), ({ method, path, body }) => {
    if (path === '/analytics/exports' || path === '/audit-log/exports') {
      if (method === 'POST') {
        const asked = body as Partial<Schemas['DataExport']>;
        files.unshift(
          file(3, {
            kind: path.startsWith('/audit') ? 'audit_log' : asked.kind!,
            status: 'pending',
            rows: null,
            expires_at: null,
            media_id: null,
          }),
        );
        return { status: 202, json: { data: files[0] } };
      }
      return {
        json: {
          data: files,
          meta: {
            limit: 25,
            next_cursor: null,
            allowed_kinds: ['attendance', 'children', 'invoices', 'audit_log'],
          },
        },
      };
    }
    if (path === '/audit-log' || path === '/users') {
      return { json: { data: [], meta: { limit: 25, next_cursor: null } } };
    }
    if (path === '/break-glass-grants') {
      return {
        json: {
          data: [
            {
              id: id(60),
              reason: 'مشكلة في الفواتير',
              status: 'closed',
              starts_at: '2026-12-19T08:00:00Z',
              expires_at: '2026-12-19T09:00:00Z',
              closed_at: '2026-12-19T08:20:00Z',
            },
          ],
          meta: { limit: 25, next_cursor: null },
        },
      };
    }
    if (path === `/media/${id(70)}`) return problem(404, 'RESOURCE_NOT_FOUND');
    return undefined;
  });
  return { api, files };
}

test('the owner asks for a file, sees it being made, and downloads only their own', async ({
  page,
  context,
}) => {
  const { api, files } = await fakeOwner(context);
  await page.goto('/console/exports');
  const cards = page.getByRole('main').getByRole('listitem');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(1)).toContainText('ينزّله من طلبه فقط');
  await expect(cards.nth(1).getByRole('button')).toHaveCount(0);
  await expectAccessible(page);

  await page.getByRole('button', { name: 'تصدير جديد' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByLabel('البيانات').getByRole('option')).toHaveCount(4);
  await sheet.getByLabel('البيانات').selectOption('children');
  await sheet.getByLabel('من يوم').fill('2026-06-01');
  await sheet.getByLabel('إلى يوم').fill('2026-10-01');
  await expect(sheet.getByText(/اختر .*92.* يومًا على الأكثر/)).toBeVisible();
  await sheet.getByRole('button', { name: 'بدء التصدير' }).click();
  expect(api.writes).toEqual([]);
  await sheet.getByLabel('من يوم').fill('2026-09-01');
  await sheet.getByRole('radio', { name: 'CSV' }).check();
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'بدء التصدير' }).click();
  await expect(cards).toHaveCount(3);
  await expect(cards.first()).toContainText('قيد التجهيز');
  expect(api.writes[0]?.body).toEqual({
    kind: 'children',
    format: 'csv',
    from: '2026-09-01',
    to: '2026-10-01',
  });
  expect(api.writes[0]?.headers['idempotency-key']).toBeTruthy();

  files[0] = { ...files[0]!, status: 'ready', rows: 96, media_id: id(70) };
  await expect(cards.first()).toContainText('جاهز', { timeout: 10_000 });
  await cards.first().getByRole('button', { name: 'تنزيل' }).click();
  await expect(cards.first().getByRole('alert')).toBeVisible();
});

test('the log is exported with the filters of its page', async ({ page, context }) => {
  const { api } = await fakeOwner(context);
  await page.goto('/console/audit?about=children&from=2026-12-01&to=2026-12-10');
  await page.getByRole('button', { name: 'تصدير السجل' }).click();
  await expect(page.getByRole('dialog').getByLabel('من يوم')).toHaveValue('2026-12-01');
  await page.getByRole('dialog').getByRole('button', { name: 'بدء التصدير' }).click();
  await expect(page).toHaveURL('/console/exports');
  await expect(page.getByRole('main').getByRole('listitem').first()).toContainText('سجل التدقيق');
  expect(api.writes[0]).toMatchObject({
    path: '/audit-log/exports',
    body: { from: '2026-12-01', to: '2026-12-10', entity_type: 'children', format: 'xlsx' },
  });
});

test('the owner reads when platform staff opened the nursery', async ({ page, context }) => {
  await fakeOwner(context);
  await page.goto('/console/audit');
  await page.getByText('وصول الدعم الفني إلى بيانات الحضانة').click();
  await expect(page.getByText('مشكلة في الفواتير')).toBeVisible();
  await expectAccessible(page);
});

for (const role of ['BRANCH_MANAGER', 'ACCOUNTANT'] as const) {
  test(`${role} gets no export`, async ({ page, context }) => {
    await signIn(context, role);
    await fakeChildren(context);
    expect((await page.goto('/console/exports'))?.status()).toBe(404);
    await page.goto('/console/audit');
    await expect(page.getByRole('button', { name: 'تحديث' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'تصدير السجل' })).toHaveCount(0);
  });
}
