/** KF-S4-FE-TCH-002: the day's reports, reading before approving, and what the family will see. */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { dayIn } from '../lib/attendance/view';
import type { ActivityEntry } from '../components/activity/data';
import { fakeActivities } from './activity-api';
import { LAYLA, OMAR, childId, fakeAttendance } from './attendance-api';
import { ROOM, fakeChildren } from './children-api';
import {
  TEXT,
  TIMEZONE,
  fakeReports,
  photo,
  report,
  reportId,
  type FakeReport,
} from './reports-api';
import { USER_ID, expectAccessible, problem, signIn } from './support';

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 1024, height: 768 };
const today = () => dayIn(TIMEZONE, Date.now());

const entry = (
  n: number,
  type: ActivityEntry['type'],
  payload: ActivityEntry['payload'],
): ActivityEntry => ({
  id: childId(500 + n),
  client_event_id: childId(500 + n),
  child: { id: OMAR.id, name: OMAR.name },
  classroom_id: OMAR.classroom_id ?? '',
  date: today(),
  type,
  payload,
  payload_version: 1,
  occurred_at: `${today()}T1${n}:15:00Z`,
  recorded_by: { id: USER_ID, display_name: 'منى سالم' },
  can_edit: true,
  media: [],
  version: 1,
});
const ENTRIES = [
  entry(0, 'MEAL', { meal: 'LUNCH', amount_eaten: 'MOST' }),
  entry(1, 'NAP', { started_at: `${today()}T10:10:00Z`, ended_at: `${today()}T11:40:00Z` }),
];
const omar = (more: Partial<FakeReport> = {}) =>
  report(1, OMAR, {
    date: today(),
    classroom_id: OMAR.classroom_id ?? '',
    activities: ENTRIES,
    missing: ['MOOD'],
    media: [photo(1)],
    ...more,
  });
const layla = (more: Partial<FakeReport> = {}) =>
  report(2, LAYLA, { date: today(), classroom_id: LAYLA.classroom_id ?? '', ...more });

async function asTeacher(context: BrowserContext, page: Page, rows: FakeReport[] = [omar()]) {
  await signIn(context, 'TEACHER');
  await page.setViewportSize(PHONE);
  await fakeAttendance(context, [OMAR, LAYLA]);
  await fakeActivities(context, [OMAR, LAYLA]);
  return fakeReports(context, rows);
}
async function asManager(context: BrowserContext, rows: FakeReport[]) {
  await signIn(context, 'BRANCH_MANAGER');
  await fakeChildren(context);
  return fakeReports(context, rows);
}
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true });
const text = (page: Page, language: 'ar' | 'en') =>
  page.getByRole('textbox', { name: language === 'ar' ? 'النص العربي' : 'النص الإنجليزي' });
const next = (page: Page) => button(page, 'معاينة ثم اعتماد');
/** A click does not scroll to a button that is off, so the page is scrolled as a reader would. */
const readOn = async (page: Page) => {
  await page.getByTestId('end-of-text').evaluate((end) => end.scrollIntoView({ block: 'center' }));
  await next(page).click();
};
const done = (api: Awaited<ReturnType<typeof fakeReports>>, step: string) =>
  api.calls.filter(({ path }) => path.endsWith(`/${step}`)).length;

test('the queue shows what waits first, with what each day lacks, and no way to approve all', async ({
  page,
  context,
}) => {
  await asTeacher(context, page, [layla({ status: 'PUBLISHED' }), omar()]);
  await page.goto('/teacher/reports');
  const rows = page.locator('main').getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('عمر خالد');
  await expect(rows.first()).toContainText('بانتظار المراجعة');
  await expect(rows.first()).toContainText('لم يُسجَّل: مزاج');
  await expect(rows.last()).toContainText('منشور');
  await expect(page.locator('main').getByRole('button')).toHaveCount(0);
  await rows.first().getByRole('link').click();
  await expect(page).toHaveURL(`/teacher/reports/${reportId(1)}`);
});

test('AC1: approving stays off until the end of the text has been on the screen', async ({
  page,
  context,
}) => {
  const long = { ar: `${'كان يومًا جميلًا.\n'.repeat(60)}`, en: TEXT.en };
  const api = await asTeacher(context, page, [omar({ content: long })]);
  await page.goto(`/teacher/reports/${reportId(1)}`);
  await expect(text(page, 'ar')).toBeVisible();
  await expect(next(page)).toBeDisabled();
  await expect(page.getByText('اقرأ التقرير حتى نهاية النص')).toBeAttached();
  await page.waitForTimeout(500);
  expect(done(api, 'open')).toBe(0);
  await page.getByTestId('end-of-text').scrollIntoViewIfNeeded();
  await next(page).scrollIntoViewIfNeeded();
  await expect(next(page)).toBeEnabled();
  expect(done(api, 'open')).toBe(1);
  expect(done(api, 'approve')).toBe(0);
});

test('a teacher corrects the text, sees what the family gets, and approves it', async ({
  page,
  context,
}) => {
  const api = await asTeacher(context, page);
  await page.goto(`/teacher/reports/${reportId(1)}`);
  await text(page, 'ar').fill('أكل عمر الغداء كله.');
  // The English text no longer says the same, so it goes unless the teacher keeps it.
  await expect(page.getByRole('checkbox', { name: /النص الإنجليزي ما زال صحيحًا/ })).toBeVisible();
  await readOn(page);
  const sheet = page.getByRole('dialog', { name: 'هكذا يراه ولي الأمر' });
  await expect(sheet.getByTestId('report')).toContainText('أكل عمر الغداء كله.');
  await expect(sheet.getByTestId('report')).toContainText('الغداء، أكل معظم الوجبة');
  await expect(sheet.getByTestId('report')).not.toContainText('لم يُسجَّل');
  expect(done(api, 'approve')).toBe(0);
  await sheet.getByRole('button', { name: 'اعتماد ونشر' }).click();
  await expect(page).toHaveURL('/teacher/reports');
  await expect(page.getByRole('listitem').filter({ hasText: 'منشور' })).toBeVisible();
  expect(api.published()).toMatchObject([{ content: { ar: 'أكل عمر الغداء كله.', en: null } }]);
});

test('a text the teacher keeps stays, and an empty report cannot be saved', async ({
  page,
  context,
}) => {
  const api = await asTeacher(context, page);
  await page.goto(`/teacher/reports/${reportId(1)}`);
  await text(page, 'ar').fill('نص آخر');
  await page.getByRole('checkbox', { name: /النص الإنجليزي ما زال صحيحًا/ }).check();
  await button(page, 'حفظ التعديل فقط').click();
  await expect(page.getByText('حُفظ التعديل. لم يُنشر التقرير بعد.')).toBeVisible();
  expect(api.rows[0]).toMatchObject({ content: { ar: 'نص آخر', en: TEXT.en } });
  await text(page, 'ar').fill('');
  await text(page, 'en').fill(' ');
  await expect(page.getByText('اكتب النص بلغة واحدة على الأقل.')).toBeVisible();
  await expect(next(page)).toBeDisabled();
});

test('a text that changed meanwhile is not overwritten without asking', async ({
  page,
  context,
}) => {
  const api = await asTeacher(context, page);
  await page.goto(`/teacher/reports/${reportId(1)}`);
  await text(page, 'ar').fill('نصي');
  api.rows = [omar({ version: 7, content: { ar: 'نص زميلتي', en: null } })];
  await button(page, 'حفظ التعديل فقط').click();
  await expect(page.getByText('عدّل شخص آخر هذا النص أثناء كتابتك')).toBeVisible();
  await expect(text(page, 'ar')).toHaveValue('نصي');
  await expect(next(page)).toBeDisabled();
  await button(page, 'عرض النص الجديد وترك تعديلي').click();
  await expect(text(page, 'ar')).toHaveValue('نص زميلتي');
});

test('a draft older than the activities says so, and a new draft must be read again', async ({
  page,
  context,
}) => {
  const api = await asTeacher(context, page, [
    omar({ is_stale: true, content_source: 'EDITED', opened_at: new Date().toISOString() }),
  ]);
  api.write = () => ({ ar: 'مسودة جديدة', en: 'A new draft' });
  await page.goto(`/teacher/reports/${reportId(1)}`);
  await expect(page.getByText('تغيّرت الأنشطة بعد كتابة هذه المسودة')).toBeVisible();
  await button(page, 'إعادة كتابة المسودة').click();
  const ask = page.getByRole('alertdialog');
  await expect(ask).toContainText('تُحذف التعديلات المكتوبة بيدك');
  await ask.getByRole('button', { name: 'إعادة كتابة المسودة' }).click();
  await expect(text(page, 'ar')).toHaveValue('مسودة جديدة');
  await next(page).scrollIntoViewIfNeeded();
  await expect.poll(() => done(api, 'open')).toBe(1);
});

test('a report without a text leads to the log or to a first draft', async ({ page, context }) => {
  const empty = { status: 'EMPTY', content: null, content_source: null } as const;
  await asTeacher(context, page, [omar(empty), layla(empty)]);
  await page.goto(`/teacher/reports/${reportId(2)}`);
  await expect(page.getByText('تظهر التقارير هنا بعد تسجيل أنشطة اليوم.')).toBeVisible();
  await page.goto(`/teacher/reports/${reportId(1)}`);
  await button(page, 'كتابة المسودة').click();
  await expect(text(page, 'ar')).toHaveValue(TEXT.ar!);
});

test('a manager reads, sends back with a note, and the teacher sees the note', async ({
  page,
  context,
}) => {
  const api = await asManager(context, [omar({ classroom_id: ROOM })]);
  await page.goto('/console/reports');
  await page.getByRole('link', { name: 'عمر خالد' }).click();
  // The text is the teacher's to change.
  await expect(page.getByText(TEXT.ar!)).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(next(page)).toBeEnabled();
  await button(page, 'إعادة إلى المعلمة').click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('textbox').fill('أضيفي ما فعله في الحديقة');
  await sheet.getByRole('button', { name: 'إعادة إلى المعلمة' }).click();
  await expect(page.getByText('أضيفي ما فعله في الحديقة')).toBeVisible();
  await expect(next(page)).toBeDisabled();
  expect(api.rows[0]).toMatchObject({ status: 'DRAFTING' });
});

test('a report sent back goes up for review again when the teacher goes on', async ({
  page,
  context,
}) => {
  const api = await asTeacher(context, page, [
    omar({ status: 'DRAFTING', review_note: 'أضيفي ما فعله في الحديقة' }),
  ]);
  await page.goto('/teacher/reports');
  await expect(page.getByText('أعاده مدير الفرع للتعديل')).toBeVisible();
  await page.getByRole('link', { name: 'عمر خالد' }).click();
  await expect(page.getByText('أضيفي ما فعله في الحديقة')).toBeVisible();
  await readOn(page);
  await page.getByRole('button', { name: 'اعتماد ونشر' }).click();
  await expect.poll(() => api.published().length).toBe(1);
});

test('a refused approval keeps the page and says why', async ({ page, context }) => {
  await asTeacher(context, page);
  await context.route('**/daily-reports/*/approve', (route) =>
    route.fulfill(problem(422, 'REPORT_ALREADY_APPROVED')),
  );
  await page.goto(`/teacher/reports/${reportId(1)}`);
  await readOn(page);
  await page.getByRole('button', { name: 'اعتماد ونشر' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
    'تم اعتماد هذا التقرير بالفعل.',
  );
});

const ai = (more: Partial<FakeReport['drafting']> = {}): Partial<FakeReport> => ({
  content_source: 'AI',
  drafting: {
    uses_ai: true,
    can_redraft: true,
    redrafts_left: 40,
    is_fallback: false,
    activity_ids: ENTRIES.map(({ id }) => id),
    ...more,
  },
});

test('KF-S5-AI-008: an AI draft is marked, and each source leads to its activity', async ({
  page,
  context,
}) => {
  await asTeacher(context, page, [omar(ai())]);
  await page.goto(`/teacher/reports/${reportId(1)}`);
  await expect(page.getByText('مسودة بالذكاء الاصطناعي من نشاطين مسجلين')).toBeVisible();
  const sources = page.getByRole('list', { name: 'الأنشطة التي كُتبت منها المسودة' });
  await expect(sources.getByRole('button')).toHaveCount(2);
  const nap = page.locator(`#activity-${ENTRIES[1]!.id}`);
  await sources.getByRole('button', { name: /^نوم/ }).click();
  await expect(nap).toBeFocused();
  await expect(nap).toBeInViewport();
  // The counter stays away while there are many left, and nobody here hears of models or tokens.
  await expect(page.getByText('بقيت', { exact: false })).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(/claude|token|prompt|model|%/i);
  await readOn(page);
  await page.getByRole('dialog').getByRole('button', { name: 'اعتماد ونشر' }).click();
  await expect(page).toHaveURL('/teacher/reports');
  await page.goto(`/teacher/reports/${reportId(1)}`);
  await expect(page.getByText('مسودة بالذكاء الاصطناعي', { exact: false })).toHaveCount(0);
});

test('a new AI draft says that it is being written, and the last ones of the day are counted', async ({
  page,
  context,
}) => {
  const api = await asTeacher(context, page, [omar(ai({ redrafts_left: 2 }))]);
  let finish = () => {};
  api.writing = new Promise((resolve) => (finish = resolve));
  await page.goto(`/teacher/reports/${reportId(1)}`);
  await expect(page.getByText('بقيت مسودتان اليوم')).toBeVisible();
  await button(page, 'إعادة كتابة المسودة').click();
  const ask = page.getByRole('alertdialog');
  await ask.getByRole('button', { name: 'إعادة كتابة المسودة' }).click();
  await expect(ask.getByRole('status')).toContainText('تُكتب المسودة من الأنشطة المسجلة.');
  finish();
  await expect(ask).toHaveCount(0);
  await expect(page.getByText('بقيت مسودة واحدة اليوم')).toBeVisible();
  // AI is away for the last one: the template writes it, and the teacher goes on.
  api.aiIsDown = true;
  await button(page, 'إعادة كتابة المسودة').click();
  await ask.getByRole('button', { name: 'إعادة كتابة المسودة' }).click();
  await expect(page.getByText('الذكاء الاصطناعي غير متاح الآن', { exact: false })).toBeVisible();
  await expect(button(page, 'إعادة كتابة المسودة')).toBeDisabled();
  await expect(page.getByText('انتهت حصة المسودات لهذا اليوم.', { exact: false })).toBeVisible();
  await text(page, 'ar').fill('يوم جميل.');
  await expect(button(page, 'حفظ التعديل فقط')).toBeEnabled();
});

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: the AI draft is accessible on a phone`, async ({ page, context }) => {
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    await asTeacher(context, page, [omar(ai({ redrafts_left: 3, is_fallback: true }))]);
    await page.goto(`/teacher/reports/${reportId(1)}`);
    await expect(page.getByRole('textbox').first()).toBeVisible();
    await expectAccessible(page);
    if (process.env.KF_SHOTS) {
      const path = `${process.env.KF_SHOTS}/ai-draft-${locale}.png`;
      await page.screenshot({ path, fullPage: true });
    }
  });
}

for (const locale of ['ar', 'en'] as const) {
  for (const [device, size] of [
    ['phone', PHONE],
    ['tablet', TABLET],
  ] as const) {
    test(`${locale}: queue, review and preview are accessible on a ${device}`, async ({
      page,
      context,
    }) => {
      await context.addCookies([
        { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
      ]);
      await asTeacher(context, page, [omar({ is_stale: true }), layla({ status: 'PUBLISHED' })]);
      await page.setViewportSize(size);
      const shot = async (n: number) => {
        await expectAccessible(page);
        if (process.env.KF_SHOTS) {
          await page.screenshot({
            path: `${process.env.KF_SHOTS}/report-${n}-${device}-${locale}.png`,
            fullPage: n === 2,
          });
        }
      };
      await page.goto('/teacher/reports');
      await expect(page.locator('main').getByRole('listitem')).toHaveCount(2);
      await shot(1);
      await page.locator('main').getByRole('listitem').first().getByRole('link').click();
      const go = page.getByRole('button', { name: /^(معاينة ثم اعتماد|Preview and approve)$/ });
      await page
        .getByTestId('end-of-text')
        .evaluate((end) => end.scrollIntoView({ block: 'center' }));
      await expect(go).toBeEnabled();
      await shot(2);
      await go.click();
      await expect(page.getByTestId('report')).toBeVisible();
      await shot(3);
    });
  }
}
