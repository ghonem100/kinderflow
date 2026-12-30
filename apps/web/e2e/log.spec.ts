/** KF-S4-FE-TCH-001 and KF-S4-QA-001: the quick log, its five taps, and logging without a network. */
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import type { RosterChild } from '../lib/attendance/types';
import { fakeActivities } from './activity-api';
import { OMAR, child, childId, fakeAttendance, storedEvents } from './attendance-api';
import { expectAccessible, readyForOffline, signIn } from './support';

/** A 6.1-inch phone. */
const PHONE = { width: 390, height: 844 };
const TABLET = { width: 1024, height: 768 };

const here = (entry: RosterChild): RosterChild => ({
  ...entry,
  today: {
    state: 'present',
    last_event: {
      event_id: childId(90),
      direction: 'CHECK_IN',
      occurred_at: new Date().toISOString(),
    },
  },
});
const NAMES = [
  ['ليلى أحمد', 'Layla Ahmed'],
  ['سليم نادر', 'Selim Nader'],
  ['مريم فؤاد', 'Mariam Fouad'],
  ['يوسف سامي', 'Youssef Samy'],
  ['نور حسن', 'Nour Hassan'],
  ['آدم طارق', 'Adam Tarek'],
  ['جنى محمود', 'Jana Mahmoud'],
  ['كريم وليد', 'Karim Walid'],
  ['سارة عادل', 'Sara Adel'],
  ['حمزة علي', 'Hamza Ali'],
  ['ملك إبراهيم', 'Malak Ibrahim'],
] as const;
/** Twelve who are in, and one who is not. */
const CLASS = [
  here(OMAR),
  ...NAMES.map(([ar, en], index) => here(child(index + 10, ar, en))),
  child(40, 'زياد منير', 'Ziad Mounir'),
];

const tile = (page: Page, name: string) => page.locator('[data-child]', { hasText: name });
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const dock = (page: Page) => page.getByTestId('log-dock');

async function open(context: BrowserContext, page: Page, roster = CLASS) {
  await signIn(context, 'TEACHER');
  await page.setViewportSize(PHONE);
  await fakeAttendance(context, roster);
  return fakeActivities(context, roster);
}

/** Taps, and counts them. */
function counter() {
  let taps = 0;
  return {
    tap: async (target: Locator) => {
      taps += 1;
      await target.click();
    },
    count: () => taps,
  };
}

test('QA-001: a meal for one child takes five taps at most, from the button in the navigation', async ({
  page,
  context,
}) => {
  const api = await open(context, page);
  await page.goto('/teacher');
  const { tap, count } = counter();
  await tap(page.getByRole('navigation').getByRole('link', { name: 'تسجيل' }));
  await tap(page.getByRole('button', { name: 'وجبة', exact: true }));
  await tap(tile(page, 'ليلى أحمد'));
  await tap(button(page, 'معظمها'));
  await tap(button(page, 'حفظ: ليلى أحمد'));
  await expect(dock(page).getByRole('status')).toContainText('تم الحفظ لـليلى أحمد');
  expect(count()).toBeLessThanOrEqual(5);
  await expect
    .poll(() => api.sent, { timeout: 15_000 })
    .toMatchObject([
      {
        child_id: childId(10),
        type: 'MEAL',
        payload: { amount_eaten: 'MOST' },
        payload_version: 1,
      },
    ]);
});

test('QA-001: a meal for the whole class takes three, and leaves out who is not in', async ({
  page,
  context,
}) => {
  const api = await open(context, page);
  await page.goto('/teacher');
  const { tap, count } = counter();
  await tap(page.getByRole('navigation').getByRole('link', { name: 'تسجيل' }));
  await tap(button(page, 'كلها'));
  await tap(button(page, 'كل الحاضرين'));
  await expect(dock(page).getByRole('status')).toContainText(/12.? طفلًا/);
  expect(count()).toBeLessThanOrEqual(3);
  await expect.poll(() => api.sent.length, { timeout: 15_000 }).toBe(12);
  expect(api.sent.map(({ child_id }) => child_id)).not.toContain(childId(40));
});

test('TCH-001: what is tapped lies in the lower 60% of a phone, and is large enough', async ({
  page,
  context,
}) => {
  await open(context, page);
  await page.goto('/teacher/log');
  await expect(tile(page, 'ليلى أحمد')).toBeVisible();
  const limit = PHONE.height * 0.4 - 1;
  for (const target of [
    ...(await dock(page).getByRole('button').all()),
    ...(await page.locator('[data-child]').all()),
  ]) {
    const box = await target.boundingBox();
    expect(box?.y).toBeGreaterThanOrEqual(limit);
    expect(box?.height).toBeGreaterThanOrEqual(56);
    expect(box?.width).toBeGreaterThanOrEqual(56);
  }
  const first = await page.locator('[data-child]').first().boundingBox();
  expect(first?.height).toBeGreaterThanOrEqual(72);
  const top = (await dock(page).boundingBox())?.y ?? 0;
  expect((first?.y ?? 0) + (first?.height ?? 0)).toBeLessThanOrEqual(top);
});

test('a slip can be undone before anything is sent', async ({ page, context }) => {
  const api = await open(context, page);
  await page.goto('/teacher/log');
  await button(page, 'كلها').click();
  await button(page, 'كل الحاضرين').click();
  await button(page, 'تراجع').click();
  await expect(dock(page).getByRole('status')).toContainText('تم التراجع');
  expect(await storedEvents(page, 'teacher')).toEqual([]);
  expect(api.sent).toEqual([]);
});

test('TCH-001: logging works without a network, shows what waits, and syncs later', async ({
  page,
  context,
}) => {
  const api = await open(context, page);
  await page.goto('/teacher/log');
  await expect(tile(page, 'ليلى أحمد')).toBeVisible();
  await readyForOffline(page, '/teacher/log');
  await context.setOffline(true);
  await page.reload();
  await button(page, 'مزاج').click();
  await tile(page, 'ليلى أحمد').click();
  await tile(page, 'سليم نادر').click();
  await button(page, 'سعيد').click();
  await button(page, 'حفظ: طفلان').click();
  const waiting = page.getByRole('list', { name: 'آخر التسجيلات' });
  await expect(waiting).toContainText('المزاج، سعيد');
  await expect(waiting).toContainText('في انتظار المزامنة');
  await expect(page.getByTestId('offline-banner')).toBeVisible();
  expect(await storedEvents(page, 'teacher')).toHaveLength(2);

  await context.setOffline(false);
  await expect.poll(() => api.sent.length, { timeout: 15_000 }).toBe(2);
  await expect(waiting).not.toContainText('في انتظار المزامنة');
  await expect.poll(() => storedEvents(page, 'teacher')).toEqual([]);
});

test('a nap is timed on the device and recorded when the child wakes', async ({
  page,
  context,
}) => {
  const api = await open(context, page);
  await page.goto('/teacher/log');
  await button(page, 'نوم').click();
  await tile(page, 'ليلى أحمد').click();
  await page.getByLabel('الوقت').fill('00:05');
  await button(page, /^بدأ النوم/).click();
  await expect(tile(page, 'ليلى أحمد')).toContainText('نائم منذ 00:05');
  expect(await storedEvents(page, 'teacher')).toEqual([]);

  await page.reload();
  await button(page, 'نوم').click();
  await tile(page, 'ليلى أحمد').click();
  await page.getByLabel('الوقت').fill('00:01');
  await button(page, /^استيقظ/).click();
  await expect(dock(page).getByRole('status')).toContainText('بعد بداية النوم');
  await page.getByLabel('الوقت').fill('');
  await button(page, /^استيقظ/).click();
  await expect(tile(page, 'ليلى أحمد')).not.toContainText('نائم');
  await expect.poll(() => api.sent.length, { timeout: 15_000 }).toBe(1);
  const { started_at, ended_at } = api.sent[0]!.payload as Record<string, string>;
  expect(Date.parse(ended_at!)).toBeGreaterThan(Date.parse(started_at!));
});

test('undoing a wake-up puts the nap back', async ({ page, context }) => {
  await open(context, page);
  await page.goto('/teacher/log');
  await button(page, 'نوم').click();
  await tile(page, 'ليلى أحمد').click();
  await page.getByLabel('الوقت').fill('00:05');
  await button(page, /^بدأ النوم/).click();
  await tile(page, 'ليلى أحمد').click();
  await button(page, /^استيقظ/).click();
  await expect(tile(page, 'ليلى أحمد')).not.toContainText('نائم');
  await button(page, 'تراجع').click();
  await expect(tile(page, 'ليلى أحمد')).toContainText('نائم منذ 00:05');
});

test('an entry that the server refuses stays in view until someone deals with it', async ({
  page,
  context,
}) => {
  const api = await open(context, page);
  api.refuse = 'REPORT_ALREADY_APPROVED';
  await page.goto('/teacher/log');
  await tile(page, 'ليلى أحمد').click();
  await button(page, 'القليل').click();
  await button(page, 'حفظ: ليلى أحمد').click();
  const notice = page.getByRole('alert').filter({ hasText: 'رفض الخادم' });
  await expect(notice).toContainText('أكل القليل', { timeout: 15_000 });
  await expect(notice).toContainText('ليلى أحمد');
});

test('the roster opens the log with the child already chosen', async ({ page, context }) => {
  await open(context, page);
  await page.goto('/teacher');
  await tile(page, 'سليم نادر').click();
  await page.getByRole('link', { name: 'تسجيل نشاط' }).click();
  await expect(tile(page, 'سليم نادر')).toHaveAttribute('aria-pressed', 'true');
});

test('ACT-004: one’s own entry can be corrected and deleted until the report is approved', async ({
  page,
  context,
}) => {
  const api = await open(context, page);
  await page.goto('/teacher/log');
  await tile(page, 'ليلى أحمد').click();
  await button(page, 'القليل').click();
  await button(page, 'حفظ: ليلى أحمد').click();
  await button(page, 'كل تسجيلات اليوم').click({ timeout: 15_000 });
  const sheet = page.getByRole('dialog', { name: 'كل تسجيلات اليوم' });
  await sheet.getByRole('button', { name: /^تصحيح/ }).click();
  await sheet.getByRole('button', { name: 'معظمها' }).click();
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet).toContainText('أكل معظم الوجبة');
  expect(api.entries[0]).toMatchObject({ payload: { amount_eaten: 'MOST' }, version: 2 });

  api.frozen = true;
  await sheet.getByRole('button', { name: /^حذف/ }).click();
  const confirm = page.getByRole('alertdialog');
  await confirm.getByRole('button', { name: 'حذف' }).click();
  await expect(confirm).toContainText('تم اعتماد هذا التقرير');
  api.frozen = false;
  await confirm.getByRole('button', { name: 'حذف' }).click();
  await expect(confirm).toHaveCount(0);
  await expect.poll(() => api.entries).toEqual([]);
});

test('ACT-008: a photo is added to an entry, and the reason shows when it may not be', async ({
  page,
  context,
}) => {
  const api = await open(context, page);
  await page.goto('/teacher/log');
  await tile(page, 'ليلى أحمد').click();
  await button(page, 'القليل').click();
  await button(page, 'حفظ: ليلى أحمد').click();
  await button(page, 'كل تسجيلات اليوم').click({ timeout: 15_000 });
  const sheet = page.getByRole('dialog', { name: 'كل تسجيلات اليوم' });
  const file = sheet.getByLabel('إضافة صورة: الغداء، أكل القليل، ليلى أحمد');
  const photo = { name: 'a.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('x') };

  await file.setInputFiles({ ...photo, name: 'a.gif', mimeType: 'image/gif' });
  await expect(sheet.getByRole('alert')).toContainText('نوع');
  api.refusePhoto = 'CONSENT_REQUIRED';
  await file.setInputFiles(photo);
  await expect(sheet.getByRole('alert')).toContainText('لا توجد موافقة من ولي الأمر');
  expect(api.photos).toEqual([]);

  api.refusePhoto = null;
  await file.setInputFiles(photo);
  await expect(sheet.getByText('تُفحص الصورة')).toBeVisible();
  await expect(sheet.getByRole('button', { name: /فتح الصورة/ })).toHaveCount(1);
  api.photoStatus = 'READY';
  await expect(sheet.getByText('تُفحص الصورة')).toHaveCount(0);
  await expect(sheet.getByRole('list', { name: /^صور/ }).locator('img')).toBeVisible();
  expect(api.photos).toMatchObject([
    { owner_type: 'activity_entry', owner_id: api.entries[0]?.id, mime: 'image/jpeg' },
  ]);
  await expectAccessible(page);
  if (process.env.KF_SHOTS)
    await page.screenshot({ path: `${process.env.KF_SHOTS}/log-photo.png` });

  // One that was added by mistake goes, and the other stays.
  await file.setInputFiles(photo);
  const remove = sheet.getByRole('button', { name: /^حذف الصورة/ });
  await expect(remove).toHaveCount(2);
  const [, wrong] = api.photos;
  await remove.last().click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('لا يمكن استرجاعها');
  api.frozen = true;
  await confirm.getByRole('button', { name: 'حذف' }).click();
  await expect(confirm).toContainText('تم اعتماد هذا التقرير');
  api.frozen = false;
  await confirm.getByRole('button', { name: 'حذف' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: /فتح الصورة/ })).toHaveCount(1);
  expect(api.photos).toHaveLength(1);
  expect(api.photos).not.toContainEqual(wrong);

  // After the approval it stays, and none can be added or deleted.
  api.frozen = true;
  await page.reload();
  await button(page, 'كل تسجيلات اليوم').click();
  await expect(sheet.getByRole('button', { name: /فتح الصورة/ })).toHaveCount(1);
  await expect(sheet.locator('input[type=file]')).toHaveCount(0);
  await expect(remove).toHaveCount(0);
});

const DOSE = {
  authorization_id: childId(70),
  child: { id: OMAR.id, name: OMAR.name },
  medication_name: 'Augmentin',
  dose: '5 ml',
  route: 'بالفم',
  instructions: 'بعد الأكل',
  window_start: '12:00',
  window_end: '13:00',
  state: 'DUE' as const,
  given_at: null,
};

test('ACT-007: a dose that is due takes two taps, and says it is final', async ({
  page,
  context,
}) => {
  const api = await open(context, page);
  api.care = {
    ...api.care,
    medications: [
      { ...DOSE, authorization_id: childId(71), medication_name: 'Zyrtec', state: 'UPCOMING' },
      DOSE,
    ],
    gaps: [{ child: DOSE.child, missing: ['NAP', 'MOOD'] }],
  };
  await page.goto('/teacher');
  const list = page.getByRole('region', { name: 'أدوية اليوم' });
  await expect(list.getByRole('listitem').first()).toContainText('Augmentin');
  await expect(list.getByRole('button')).toHaveCount(1);
  await expect(tile(page, 'عمر خالد')).toContainText('لم يُسجَّل: نوم، مزاج');
  await expectAccessible(page);
  if (process.env.KF_SHOTS) await page.screenshot({ path: `${process.env.KF_SHOTS}/care-ar.png` });

  await list.getByRole('button', { name: 'إعطاء الدواء: Augmentin، عمر خالد' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('بعد الأكل');
  api.refuseDose = 'outside_window';
  await confirm.getByRole('button', { name: 'نعم، أخذ الجرعة' }).click();
  await expect(confirm).toContainText('الوقت المسموح من 12:00 إلى 13:00');
  api.refuseDose = null;
  await confirm.getByRole('button', { name: 'نعم، أخذ الجرعة' }).click();
  await expect(list.getByRole('listitem').filter({ hasText: 'Augmentin' })).toContainText('أُعطي');
  expect(api.doses).toHaveLength(1);
});

test('without a network the medicines are not shown, and the page says why', async ({
  page,
  context,
}) => {
  const api = await open(context, page);
  api.care = { ...api.care, medications: [DOSE] };
  await page.goto('/teacher');
  await expect(page.getByText('Augmentin')).toBeVisible();
  await readyForOffline(page, '/teacher');
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('قائمة الأدوية تحتاج إلى اتصال')).toBeVisible();
  await expect(page.getByText('Augmentin')).toHaveCount(0);
});

for (const locale of ['ar', 'en'] as const) {
  for (const [name, size] of Object.entries({ phone: PHONE, tablet: TABLET })) {
    test(`${locale}: the quick log is accessible on a ${name}`, async ({ page, context }) => {
      await context.addCookies([
        { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
      ]);
      await open(context, page);
      await page.setViewportSize(size);
      await page.goto('/teacher/log');
      const first = tile(page, OMAR.name[locale]);
      await first.click();
      await expectAccessible(page);
      if (process.env.KF_SHOTS)
        await page.screenshot({ path: `${process.env.KF_SHOTS}/log-1-${name}-${locale}.png` });
      for (const type of locale === 'ar'
        ? ['تعلّم', 'حفاض', 'ملاحظة', 'نوم']
        : ['Learning', 'Diaper', 'Note', 'Nap']) {
        await button(page, type).first().click();
      }
      await expectAccessible(page);
      if (process.env.KF_SHOTS)
        await page.screenshot({ path: `${process.env.KF_SHOTS}/log-2-${name}-${locale}.png` });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBe(0);
    });
  }
}
