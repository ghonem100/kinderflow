/** KF-S2-FE-PAR-001 acceptance: a parent's own children, their consents and pickup people. */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { components } from '@kf/contracts';
import { LAYLA, MONA, child, defaults, fakeChildren } from './children-api';
import { expectAccessible, problem, signIn } from './support';

const OMAR = '0198f2c4-7d1e-7abc-8def-0000000000c2';
const STRANGER = '0198f2c4-7d1e-7abc-8def-0000000000c9';

const family = (id: string, ar: string, en: string): components['schemas']['ChildFamily'] => {
  const { name, date_of_birth, status, branch_id, classroom_id, enrolled_on } = child(id, ar, en);
  return {
    ...{ id, name, date_of_birth, status, branch_id, classroom_id, enrolled_on },
    view: 'family',
    branch_name: { ar: 'مدينة نصر', en: 'Nasr City' },
    classroom_name: { ar: 'العصافير', en: 'Sparrows' },
    photo_media_id: null,
    photo_thumb_url: null,
    alerts: [],
  };
};

async function openAsParent(context: BrowserContext) {
  await signIn(context, 'PARENT');
  const data = defaults();
  data.children = [
    family(LAYLA, 'ليلى أحمد', 'Layla Ahmed'),
    family(OMAR, 'عمر أحمد', 'Omar Ahmed'),
  ];
  return fakeChildren(context, data);
}
const switcher = (page: Page) => page.getByRole('navigation', { name: 'اختيار الطفل' });
const panel = (page: Page) => page.getByRole('tabpanel');

test('AC1: a parent moves between two children and sees nobody else', async ({ page, context }) => {
  const api = await openAsParent(context);
  await page.goto('/parent/more');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('أطفالي');
  await expect(page.locator('main').getByRole('listitem')).toHaveCount(2);
  await expect(page.locator('main')).toContainText('العصافير · مدينة نصر');
  await expectAccessible(page);
  await page.getByRole('link', { name: 'ليلى أحمد' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ليلى أحمد');
  await expect(page.getByRole('tab')).toHaveText([
    'البيانات',
    'بياناتي',
    'المصرح لهم بالاستلام',
    'الصحة',
    'الأدوية',
    'الموافقات',
    'الحوادث',
    'المستندات',
  ]);
  await expect(panel(page)).toContainText('مدينة نصر');

  // The tab stays open for the next child.
  await page.getByRole('tab', { name: 'الموافقات' }).click();
  await switcher(page).getByRole('link', { name: 'عمر أحمد' }).click();
  await expect(page).toHaveURL(`/parent/children/${OMAR}?tab=consents`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('عمر أحمد');
  await expect(page.getByRole('tab', { name: 'الموافقات' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(switcher(page).getByRole('link', { name: 'عمر أحمد' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  // Lists that a parent may not read are not asked for.
  expect(api.calls.filter(({ path }) => ['/branches', '/classrooms'].includes(path))).toEqual([]);

  await page.goto(`/parent/children/${STRANGER}`);
  await expect(
    page.getByText('لم نجد هذا العنصر. ربما حُذف. ارجع إلى القائمة وحدّثها.'),
  ).toBeVisible();
});

test('a parent changes their own details and nobody’s place in the family', async ({
  page,
  context,
}) => {
  const api = await openAsParent(context);
  await page.goto(`/parent/children/${LAYLA}?tab=guardians`);
  await expect(panel(page).getByRole('button')).toHaveText(['تعديل']);
  await panel(page).getByRole('button', { name: 'تعديل' }).click();
  await page.locator('[name="/phone"]').fill('01512345678');
  await page.getByRole('dialog').getByRole('button', { name: 'حفظ' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(api.writes.map(({ path, body }) => [path, body])).toEqual([
    [`/guardians/${MONA}`, { phone: '+201512345678' }],
  ]);
});

test('AC2: a consent says what it does before it is confirmed', async ({ page, context }) => {
  const api = await openAsParent(context);
  await page.goto(`/parent/children/${LAYLA}?tab=consents`);
  const card = (question: string) =>
    panel(page)
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { name: question }) });
  // Answered once: only the other answer is left. Not answered: both are open.
  await expect(card('تصوير الطفل في الحضانة').getByRole('button')).toHaveText(['سحب الموافقة']);
  await expect(card('استخدام بيانات الطفل').getByRole('button')).toHaveText(['أوافق', 'لا أوافق']);

  await card('ظهور الطفل في الصور الجماعية').getByRole('button', { name: 'أوافق' }).click();
  const ask = page.getByRole('alertdialog');
  await expect(ask).toContainText('ترى أسر الأطفال الآخرين الصور الجماعية التي يظهر فيها الطفل.');
  await expectAccessible(page);
  expect(api.writes).toEqual([]);
  await ask.getByRole('button', { name: 'إلغاء' }).click();
  expect(api.writes).toEqual([]);

  await card('ظهور الطفل في الصور الجماعية').getByRole('button', { name: 'أوافق' }).click();
  await ask.getByRole('button', { name: 'تأكيد الموافقة' }).click();
  await expect(ask).toHaveCount(0);
  expect(api.writes).toMatchObject([
    {
      method: 'PUT',
      path: `/children/${LAYLA}/consents`,
      body: { consents: [{ type: 'PHOTO_GROUP', granted: true }] },
      headers: { 'if-match': '"3"' },
    },
  ]);
});

test('an answer from the other parent is shown before this one counts', async ({
  page,
  context,
}) => {
  const api = await openAsParent(context);
  api.answer = ({ method }) => (method === 'PUT' ? problem(409, 'VERSION_CONFLICT') : undefined);
  await page.goto(`/parent/children/${LAYLA}?tab=consents`);
  await page.getByRole('button', { name: 'سحب الموافقة' }).click();
  api.data.consents = {
    version: 4,
    consents: api.data.consents.consents.map((consent) => ({ ...consent, granted: false })),
  };
  await page.getByRole('button', { name: 'تأكيد عدم الموافقة' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(panel(page)).toContainText('تغيّر هذا السجل أثناء التعديل.');
  await expect(page.getByRole('button', { name: 'سحب الموافقة' })).toHaveCount(0);
});

test('a pickup person waits for approval, and an edit asks for it again', async ({
  page,
  context,
}) => {
  const api = await openAsParent(context);
  await page.goto(`/parent/children/${LAYLA}?tab=pickups`);
  await expect(panel(page)).toContainText('غير مصرح له بالاستلام حتى يوافق مدير الفرع.');
  // Whether an entry counts is the nursery's decision, and full ID numbers are for staff.
  for (const name of ['موافقة', 'إيقاف التصريح', 'إظهار أرقام الهوية كاملة']) {
    await expect(page.getByRole('button', { name })).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'إضافة شخص' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toContainText('غير مصرح له بالاستلام حتى يوافق مدير الفرع.');
  await sheet.locator('[name="/full_name"]').fill('هدى سالم');
  await sheet.locator('[name="/relationship"]').fill('خالة');
  await sheet.locator('[name="/phone"]').fill('01112345678');
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet).toHaveCount(0);
  expect(api.writes[0]?.body).toMatchObject({ full_name: 'هدى سالم', phone: '+201112345678' });

  await panel(page)
    .getByRole('listitem')
    .filter({ hasText: 'كريم أحمد' })
    .getByRole('button', { name: 'تعديل' })
    .click();
  await expect(sheet).toContainText('يتوقف التصريح حتى يوافق مدير الفرع من جديد');
});
