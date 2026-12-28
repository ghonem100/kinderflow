/** KF-S2-FE-CON-003 acceptance: a manager decides who may collect a child. */
import { expect, test, type Page } from '@playwright/test';
import { LAYLA, fakeChildren, pickup } from './children-api';
import { expectAccessible, problem, signIn } from './support';

const QUEUE = '/console/approvals';
const PHOTO = '0198f2c4-7d1e-7abc-8def-0000000000f1';
const requests = (page: Page) => page.locator('main').getByRole('listitem');

test('AC1: a request shows the photo, the masked ID and that it does not count yet', async ({
  page,
  context,
}) => {
  await signIn(context, 'BRANCH_MANAGER');
  const api = await fakeChildren(context);
  api.data.pickups = [
    pickup('سارة سالم', 'pending_approval', { photo_media_id: PHOTO }),
    pickup('كريم أحمد', 'active'),
  ];
  const pixel = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  api.answer = ({ path }) =>
    path === `/media/${PHOTO}`
      ? {
          json: {
            data: {
              id: PHOTO,
              status: 'READY',
              mime_type: 'image/gif',
              links: { url: pixel, thumb_url: pixel, expires_at: '2099-01-01T00:00:00Z' },
            },
          },
        }
      : undefined;
  await page.goto(QUEUE);
  await expect(requests(page)).toHaveCount(1);
  const request = requests(page).first();
  await expect(request).toContainText('سارة سالم');
  await expect(request.locator('img')).toHaveAttribute('src', pixel);
  await expect(request).toContainText('••••4321');
  await expect(request).toContainText('غير مصرح له بالاستلام حتى يوافق مدير الفرع.');
  await expect(request.getByRole('link', { name: 'ليلى أحمد' })).toHaveAttribute(
    'href',
    `/console/children/${LAYLA}?tab=pickups`,
  );
  await expectAccessible(page);
  // Reading full ID numbers is audited, so the queue never asks for them.
  expect(api.calls.map(({ query }) => query.get('include'))).not.toContain('national_id');
});

test('AC2: approving takes the request off the list', async ({ page, context }) => {
  await signIn(context, 'BRANCH_MANAGER');
  const api = await fakeChildren(context);
  const [sara] = api.data.pickups;
  await page.goto(QUEUE);
  api.answer = ({ method }) => {
    if (method === 'POST') api.data.pickups = [];
    return undefined;
  };
  await page.getByRole('button', { name: 'الموافقة على سارة سالم' }).click();
  await expect(page.getByText('أصبح سارة سالم مصرحًا له بالاستلام')).toBeVisible();
  await expect(page.getByText('لا توجد طلبات بانتظار الموافقة.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  expect(api.writes).toMatchObject([
    {
      path: `/children/${LAYLA}/authorized-pickups/${sara?.id}/approve`,
      headers: { 'if-match': '"1"' },
    },
  ]);
});

test('details that the parent changed meanwhile are shown before they are approved', async ({
  page,
  context,
}) => {
  await signIn(context, 'BRANCH_MANAGER');
  const api = await fakeChildren(context);
  const [sara] = api.data.pickups;
  await page.goto(QUEUE);
  api.answer = ({ method }) => {
    if (method !== 'POST') return undefined;
    api.data.pickups = [pickup('هدى سالم', 'pending_approval', { id: sara?.id ?? '', version: 2 })];
    return problem(409, 'VERSION_CONFLICT');
  };
  await page.getByRole('button', { name: 'الموافقة على سارة سالم' }).click();
  await expect(requests(page).first()).toContainText('هدى سالم');
  await expect(requests(page).first()).toContainText('تغيّر هذا السجل أثناء التعديل.');
});

test('refusing asks first and deletes the request', async ({ page, context }) => {
  await signIn(context, 'BRANCH_MANAGER');
  const api = await fakeChildren(context);
  await page.goto(QUEUE);
  await page.getByRole('button', { name: 'رفض سارة سالم' }).click();
  const ask = page.getByRole('alertdialog');
  await expect(ask).toContainText('لن يستطيع هذا الشخص استلام الطفل');
  expect(api.writes).toEqual([]);
  api.data.pickups = [];
  await ask.getByRole('button', { name: 'رفض', exact: true }).click();
  await expect(page.getByText('لا توجد طلبات بانتظار الموافقة.')).toBeVisible();
  expect(api.writes.map(({ method }) => method)).toEqual(['DELETE']);
});

test('nobody else has the queue', async ({ page, context }) => {
  await signIn(context, 'RECEPTIONIST');
  await fakeChildren(context);
  expect((await page.goto(QUEUE))?.status()).toBe(404);
});
