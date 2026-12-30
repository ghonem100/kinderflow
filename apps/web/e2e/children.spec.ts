/** KF-S2-FE-CON-002 acceptance: the list of children and one child's record, by role. */
import { expect, test, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import {
  ALLERGY,
  LAYLA,
  MONA,
  OTHER_BRANCH,
  child,
  defaults,
  fakeChildren,
  pickup,
} from './children-api';
import { expectAccessible, problem, signIn } from './support';

const rows = (page: Page) => page.getByRole('row').filter({ has: page.getByRole('cell') });
const tab = (page: Page, name: string) => page.getByRole('tab', { name });
const RECORD = `/console/children/${LAYLA}`;

test('the list searches and filters, and opens a record', async ({ page, context }) => {
  await signIn(context, 'BRANCH_MANAGER');
  const api = await fakeChildren(context);
  await page.goto('/console/children');
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first()).toContainText('العصافير');
  await expect(rows(page).first()).toContainText('حساسية: حساسية من الفول السوداني');

  // One letter is not a search yet.
  await page.getByLabel('البحث بالاسم').fill('ع');
  await expect(page.getByText('اكتب حرفين على الأقل.')).toBeVisible();
  await page.getByLabel('البحث بالاسم').fill('عمر');
  await expect(rows(page)).toHaveCount(1);
  expect(api.calls.map(({ query }) => query.get('q'))).not.toContain('ع');

  await page.getByLabel('الحالة').selectOption('WITHDRAWN');
  await expect(page.getByText('لا توجد نتائج.')).toBeVisible();
  await page.getByRole('button', { name: 'مسح البحث والفلاتر' }).click();
  await expect(rows(page)).toHaveCount(2);

  await page.getByRole('link', { name: 'ليلى أحمد' }).click();
  await expect(page).toHaveURL(RECORD);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ليلى أحمد');
  await expect(page.locator('aside').getByRole('link', { name: 'الأطفال' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('AC1: a teacher sees no financial tab, no documents and no medical notes', async ({
  page,
  context,
}) => {
  await signIn(context, 'TEACHER');
  const data = defaults();
  const {
    id,
    name,
    date_of_birth,
    status,
    branch_id,
    classroom_id,
    photo_media_id,
    photo_thumb_url,
  } = child(LAYLA, 'ليلى أحمد', 'Layla Ahmed');
  data.children = [
    {
      ...{
        id,
        name,
        date_of_birth,
        status,
        branch_id,
        classroom_id,
        photo_media_id,
        photo_thumb_url,
      },
      view: 'classroom',
      alerts: [ALLERGY],
    },
  ];
  data.medical = [{ ...ALLERGY, view: 'alert', child_id: LAYLA }];
  const api = await fakeChildren(context, data);
  await page.goto('/teacher/children');
  await page.getByRole('link', { name: 'ليلى أحمد' }).click();
  await expect(page).toHaveURL(`/teacher/children/${LAYLA}`);
  await expect(page.getByRole('tab')).toHaveText([
    'البيانات',
    'أولياء الأمور',
    'المصرح لهم بالاستلام',
    'الصحة',
    'الأدوية',
    'الموافقات',
    'الحوادث',
  ]);
  await tab(page, 'الصحة').click();
  await expect(page.getByRole('tabpanel')).toContainText('حساسية من الفول السوداني');
  await expect(page.getByRole('tabpanel').getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'تعديل البيانات' })).toHaveCount(0);
  await expectAccessible(page);
  // Nothing the role may not read was asked for.
  const asked = api.calls.map(({ path }) => path);
  for (const path of ['/branches', `/children/${LAYLA}/documents`]) {
    expect(asked).not.toContain(path);
  }
});

test('AC2: alerts stay in view on every tab, with an icon and words', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  await fakeChildren(context);
  await page.goto(RECORD);
  const alerts = page.getByRole('list', { name: 'تنبيهات صحية' });
  for (const name of await page.getByRole('tab').allTextContents()) {
    await tab(page, name).click();
    await expect(alerts).toBeVisible();
  }
  await expect(alerts.getByRole('listitem')).toHaveText('حساسية: حساسية من الفول السوداني');
  await expect(alerts.locator('svg')).toHaveCount(1);
});

test('the tabs follow the arrow keys and stay after a reload', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  await fakeChildren(context);
  await page.goto(RECORD);
  await tab(page, 'البيانات').focus();
  // In Arabic the next tab is on the left.
  await page.keyboard.press('ArrowLeft');
  await expect(tab(page, 'أولياء الأمور')).toBeFocused();
  await expect(page.getByRole('tabpanel')).toContainText('منى سالم');
  await page.reload();
  await expect(tab(page, 'أولياء الأمور')).toHaveAttribute('aria-selected', 'true');
});

test('an edit sends only what changed, with the version that was read', async ({
  page,
  context,
}) => {
  await signIn(context, 'BRANCH_MANAGER');
  const api = await fakeChildren(context);
  await page.goto(RECORD);
  await page.getByRole('button', { name: 'تعديل البيانات' }).click();
  const sheet = page.getByRole('dialog', { name: 'تعديل البيانات' });
  await sheet.getByLabel('الاسم بالإنجليزية').fill('Laila Ahmed');
  await sheet.getByLabel('الفرع').selectOption({ label: 'المعادي' });
  await expect(sheet.getByLabel('الفصل')).toHaveValue('');
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText('تم الحفظ')).toBeVisible();
  expect(api.writes).toHaveLength(1);
  expect(api.writes[0]?.headers['if-match']).toBe('"1"');
  expect(api.writes[0]?.body).toEqual({
    name: { ar: 'ليلى أحمد', en: 'Laila Ahmed' },
    branch_id: OTHER_BRANCH,
    classroom_id: null,
  });
});

test('a sheet with typed text asks before it closes', async ({ page, context }) => {
  await signIn(context, 'BRANCH_MANAGER');
  await fakeChildren(context);
  await page.goto(`${RECORD}?tab=guardians`);
  const add = page.getByRole('button', { name: 'إضافة ولي أمر' });
  await add.click();
  const sheet = page.getByRole('dialog', { name: 'إضافة ولي أمر' });
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(add).toBeFocused();

  await add.click();
  await sheet.getByLabel('الاسم الكامل').fill('أحمد');
  await page.keyboard.press('Escape');
  await expect(sheet.getByRole('alert')).toContainText('إغلاق دون حفظ؟');
  await sheet.getByRole('button', { name: 'متابعة التعديل' }).click();
  await expect(sheet.getByLabel('الاسم الكامل')).toHaveValue('أحمد');
});

test('a guardian is added, invited, and the last primary one stays', async ({ page, context }) => {
  await signIn(context, 'RECEPTIONIST');
  const api = await fakeChildren(context, defaults(), ({ method }) =>
    method === 'DELETE' ? problem(422, 'LAST_PRIMARY_GUARDIAN') : undefined,
  );
  await page.goto(`${RECORD}?tab=guardians`);
  await page.getByRole('button', { name: 'إضافة ولي أمر' }).click();
  const sheet = page.getByRole('dialog', { name: 'إضافة ولي أمر' });
  await sheet.getByLabel('الاسم الكامل').fill('أحمد علي');
  await sheet.getByLabel('رقم الموبايل').fill('123');
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet.getByLabel('رقم الموبايل')).toBeFocused();
  await expect(sheet.getByText('اكتب رقمًا صحيحًا')).toBeVisible();
  await expect(sheet.getByText('حدد صلته بالطفل.')).toBeVisible();
  expect(api.writes).toHaveLength(0);
  await sheet.getByLabel('رقم الموبايل').fill('٠١٠ ١٢٣٤ ٥٦٧٨');
  await sheet.getByLabel('صلته بالطفل').selectOption('FATHER');
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet).toHaveCount(0);
  expect(api.writes.at(-1)?.body).toEqual({
    profile: { full_name: 'أحمد علي', phone: '+201012345678' },
    relationship: 'FATHER',
    is_primary: false,
  });

  await page.getByRole('button', { name: 'دعوة إلى تطبيق ولي الأمر' }).click();
  await expect(page.getByText('أُرسلت الدعوة إلى mona@example.com')).toBeVisible();
  expect(api.writes.at(-1)?.path).toBe(`/guardians/${MONA}/invite`);

  await page.getByRole('button', { name: 'إزالة من ملف الطفل' }).click();
  const confirm = page.getByRole('alertdialog');
  await confirm.getByRole('button', { name: 'إزالة من ملف الطفل' }).click();
  await expect(confirm.getByRole('alert')).toContainText('ولي أمر أساسي واحد');
  await expectAccessible(page);
});

test('answers of the family name who gave them', async ({ page, context }) => {
  await signIn(context, 'RECEPTIONIST');
  const api = await fakeChildren(context);
  await page.goto(`${RECORD}?tab=consents`);
  await expect(page.getByRole('tabpanel')).toContainText('أجاب منى سالم في 1 ديسمبر 2026');
  await page.getByRole('button', { name: 'تسجيل إجابات الأسرة' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet.getByText('اختر ولي الأمر.')).toBeVisible();
  await sheet.getByLabel('من أجاب؟').selectOption(MONA);
  await sheet
    .getByRole('group', { name: 'ظهور الطفل في الصور الجماعية' })
    .getByRole('radio', { name: 'نعم' })
    .check();
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet).toHaveCount(0);
  expect(api.writes[0]?.headers['if-match']).toBe('"3"');
  // The question nobody answered is left out, not answered with no.
  expect(api.writes[0]?.body).toEqual({
    guardian_id: MONA,
    consents: [
      { type: 'PHOTO_INTERNAL', granted: true },
      { type: 'PHOTO_GROUP', granted: true },
    ],
  });
});

test('a document is uploaded to storage first, then added', async ({ page, context }) => {
  await signIn(context, 'RECEPTIONIST');
  const MEDIA = '0198f2c4-7d1e-7abc-8def-0000000000f1';
  const api = await fakeChildren(context, defaults(), ({ method, path }) =>
    method === 'POST' && path === '/media/uploads'
      ? {
          status: 201,
          json: {
            data: {
              id: MEDIA,
              upload: {
                url: 'http://localhost:3101/storage/put',
                method: 'PUT',
                headers: { 'content-type': 'application/pdf', 'x-check': 'yes' },
                expires_at: '2027-01-01T00:00:00Z',
              },
            },
          },
        }
      : undefined,
  );
  const stored: (string | undefined)[] = [];
  await context.route('**/storage/put', (route) => {
    stored.push(route.request().headers()['x-check']);
    return route.fulfill({ status: 200 });
  });
  await page.goto(`${RECORD}?tab=documents`);
  await page.getByRole('button', { name: 'إضافة مستند' }).click();
  const sheet = page.getByRole('dialog');
  const file = sheet.locator('input[type=file]');
  await file.setInputFiles({
    name: 'a.exe',
    mimeType: 'application/x-msdownload',
    buffer: Buffer.from('x'),
  });
  await expect(sheet.getByRole('alert')).toContainText('نوع');
  expect(api.writes).toHaveLength(0);

  await file.setInputFiles({
    name: 'شهادة.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF'),
  });
  await expect(sheet.getByRole('status')).toContainText('شهادة.pdf');
  await sheet.getByLabel('نوع المستند').selectOption('BIRTH_CERTIFICATE');
  await sheet.getByLabel('العنوان').fill('شهادة ميلاد ليلى');
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet).toHaveCount(0);
  expect(stored).toEqual(['yes']);
  expect(api.writes.map(({ path }) => path)).toEqual([
    '/media/uploads',
    `/media/uploads/${MEDIA}/complete`,
    `/children/${LAYLA}/documents`,
  ]);
  expect(api.writes[2]?.body).toEqual({
    media_id: MEDIA,
    type: 'BIRTH_CERTIFICATE',
    title: 'شهادة ميلاد ليلى',
  });
});

test('pickups: waiting entries say so, and full ID numbers are asked for', async ({
  page,
  context,
}) => {
  await signIn(context, 'BRANCH_MANAGER');
  const api = await fakeChildren(context);
  await page.goto(`${RECORD}?tab=pickups`);
  const waiting = page.getByRole('listitem').filter({ hasText: 'سارة سالم' });
  await expect(waiting).toContainText('بانتظار الموافقة');
  await expect(waiting).toContainText('غير مصرح له بالاستلام حتى يوافق مدير الفرع.');
  await expect(waiting).toContainText('••••4321');
  await page.getByRole('button', { name: 'إظهار أرقام الهوية كاملة' }).click();
  await expect(waiting).toContainText('29001011234321');
  await page.getByRole('button', { name: 'إخفاء أرقام الهوية' }).click();
  await expect(waiting).not.toContainText('29001011234321');
  await waiting.getByRole('button', { name: 'موافقة' }).click();
  await expect(page.getByText('أصبح سارة سالم مصرحًا له')).toBeVisible();
  expect(api.writes[0]?.path).toMatch(/approve$/);
  expect(api.writes[0]?.headers['if-match']).toBe('"1"');
  await expectAccessible(page);
});

test('pickups: a permission that ended does not read as authorized, and can be renewed', async ({
  page,
  context,
}) => {
  await signIn(context, 'BRANCH_MANAGER');
  const api = await fakeChildren(context);
  api.data.pickups = [pickup('سارة سالم', 'active', { valid_until: '2026-01-31' })];
  await page.goto(`${RECORD}?tab=pickups`);
  const entry = page.getByRole('listitem').filter({ hasText: 'سارة سالم' });
  await expect(entry).toContainText('انتهى التصريح في 31 يناير 2026');
  await expect(entry.getByText('مصرح له', { exact: true })).toHaveCount(0);
  await entry.getByRole('button', { name: /تعديل/ }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByLabel('آخر يوم في التصريح')).toHaveValue('2026-01-31');
  await sheet.getByLabel('آخر يوم في التصريح').fill('');
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect.poll(() => api.writes[0]?.body).toEqual({ valid_until: null });
});

test('only the owner withdraws a child, and a withdrawn record cannot be edited', async ({
  page,
  context,
}) => {
  await signIn(context, 'OWNER');
  const data = defaults();
  const api = await fakeChildren(context, data);
  await page.goto(RECORD);
  await page.getByRole('button', { name: 'سحب الطفل من الحضانة' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'تأكيد السحب' }).click();
  await expect(sheet.getByText('اكتب السبب.')).toBeVisible();
  await sheet.getByLabel('سبب السحب').fill('انتقال الأسرة');
  // Still in the building.
  api.answer = ({ path }) =>
    path.endsWith('/withdraw') ? problem(409, 'STATE_TRANSITION_INVALID') : undefined;
  await sheet.getByRole('button', { name: 'تأكيد السحب' }).click();
  await expect(sheet.getByText('سجّل انصرافه من البوابة أولًا')).toBeVisible();
  api.answer = () => undefined;
  data.children[0] = child(LAYLA, 'ليلى أحمد', 'Layla Ahmed', {
    status: 'WITHDRAWN',
    withdrawn_on: '2026-12-28',
    withdrawal_reason: 'انتقال الأسرة',
    retention_until: '2031-12-28',
  });
  await sheet.getByRole('button', { name: 'تأكيد السحب' }).click();
  await expect(page.getByText('انسحب الطفل في 28 ديسمبر 2026.')).toBeVisible();
  await expect(page.getByText('28 ديسمبر 2031')).toBeVisible();
  await expect(page.getByRole('button', { name: 'تعديل البيانات' })).toHaveCount(0);
  expect(api.writes[0]?.path).toBe(`/children/${LAYLA}/withdraw`);
});

test('a child out of reach is not found, and the address says nothing more', async ({
  page,
  context,
}) => {
  await signIn(context, 'TEACHER');
  const data = defaults();
  data.children = [];
  await fakeChildren(context, data);
  await page.goto(`/teacher/children/${LAYLA}`);
  await expect(page.getByRole('alert').filter({ hasText: 'لم نجد هذا العنصر' })).toBeVisible();
});

for (const locale of ['ar', 'en'] as const) {
  for (const width of [390, 1280]) {
    test(`${locale}: list and record are accessible at ${width}px`, async ({ page, context }) => {
      await context.addCookies([
        { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
      ]);
      await page.setViewportSize({ width, height: 844 });
      await signIn(context, 'BRANCH_MANAGER');
      await fakeChildren(context);
      for (const path of ['/console/children', RECORD]) {
        await page.goto(path);
        await expect(page.getByText(ALLERGY.summary).first()).toBeVisible();
        await expectAccessible(page);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, path).toBe(0);
      }
      for (const name of await page.getByRole('tab').allTextContents()) {
        await page.getByRole('tab', { name }).click();
        await expect(page.getByRole('tabpanel')).toBeVisible();
        await expectAccessible(page);
      }
    });
  }
}
