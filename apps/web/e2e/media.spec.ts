/** Photos and files on a child's record (KF-S2-FE-CON-002, with KF-S2-CHILD-008). */
import { expect, test } from '@playwright/test';
import { LAYLA, child, defaults, fakeChildren } from './children-api';
import { signIn } from './support';

const MEDIA = '0198f2c4-7d1e-7abc-8def-0000000000f1';
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

test('the list shows photos from the links it came with', async ({ page, context }) => {
  await signIn(context, 'BRANCH_MANAGER');
  const data = defaults();
  data.children = [
    child(LAYLA, 'ليلى أحمد', 'Layla Ahmed', { photo_media_id: MEDIA, photo_thumb_url: PIXEL }),
    // No link: the family did not agree to photos, or the check is still running.
    child('0198f2c4-7d1e-7abc-8def-0000000000c2', 'عمر حسن', 'Omar', { photo_media_id: MEDIA }),
  ];
  const api = await fakeChildren(context, data);
  await page.goto('/console/children');
  await expect(page.locator('tbody img')).toHaveCount(1);
  await expect(page.locator('tbody img')).toHaveAttribute('src', PIXEL);
  expect(api.calls.filter(({ path }) => path.startsWith('/media/'))).toEqual([]);
});

test('a file that fails the check has to be chosen again', async ({ page, context }) => {
  await signIn(context, 'BRANCH_MANAGER');
  await fakeChildren(context, defaults(), ({ method, path }) => {
    if (method === 'POST' && path === '/media/uploads') {
      const upload = { url: 'http://localhost:3101/storage/put', method: 'PUT', headers: {} };
      return { status: 201, json: { data: { id: MEDIA, upload } } };
    }
    return path === `/media/${MEDIA}`
      ? { json: { data: { id: MEDIA, status: 'QUARANTINED', links: null } } }
      : undefined;
  });
  await context.route('**/storage/put', (route) => route.fulfill({ status: 200 }));
  await page.goto(`/console/children/${LAYLA}?tab=documents`);
  await page.getByRole('button', { name: 'إضافة مستند' }).click();
  const sheet = page.getByRole('dialog');
  await sheet
    .locator('input[type=file]')
    .setInputFiles({ name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
  await expect(sheet.getByRole('alert')).toHaveText('لم يجتز الملف الفحص. اختر ملفًا آخر.');
  await expect(sheet.locator('[name="/media_id"]')).toHaveValue('');
});
