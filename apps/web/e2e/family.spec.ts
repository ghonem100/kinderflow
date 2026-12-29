/** KF-S4-FE-PAR-001..003 and the browser's half of KF-S4-QA-002: what a parent reads, and nothing more. */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { dayIn } from '../lib/attendance/view';
import { fakeFamily } from './family-api';
import {
  TEXT,
  TIMEZONE,
  fakeReports,
  photo,
  photoId,
  report,
  type FakeReport,
} from './reports-api';
import { expectAccessible, signIn } from './support';

const PHONE = { width: 390, height: 844 };
const child = (n: number, ar: string, en: string) => ({
  id: `0198f2c4-7d1e-7abc-8def-0000000000c${n}`,
  name: { ar, en },
});
const LAYLA = child(1, 'ليلى أحمد', 'Layla Ahmed');
const OMAR = child(2, 'عمر أحمد', 'Omar Ahmed');
const DAY_MS = 86_400_000;
const day = (ago = 0) => dayIn(TIMEZONE, Date.now() - ago * DAY_MS);

const meal = (date: string): FakeReport['activities'][number] => ({
  id: `0198f2c4-7d1e-7abc-8def-0000000a${date.slice(5).replace('-', '')}`,
  client_event_id: '0198f2c4-7d1e-7abc-8def-0000000a0001',
  child: LAYLA,
  classroom_id: '',
  date,
  type: 'MEAL',
  payload: { meal: 'BREAKFAST', amount_eaten: 'MOST' },
  payload_version: 1,
  occurred_at: `${date}T07:05:00Z`,
  recorded_by: { id: '', display_name: 'منى سالم' },
  can_edit: false,
  media: [photo(4)],
  version: 1,
});
const published = (n: number, date: string, more: Partial<FakeReport> = {}) =>
  report(n, LAYLA, {
    date,
    classroom_id: '',
    status: 'PUBLISHED',
    published_at: `${date}T13:30:00Z`,
    approved_by: { id: '', display_name: 'منى سالم' },
    activities: [meal(date)],
    media: [photo(1), photo(2)],
    ...more,
  });

async function asParent(
  context: BrowserContext,
  page: Page,
  rows: FakeReport[],
  children = [LAYLA, OMAR],
) {
  await signIn(context, 'PARENT');
  await page.setViewportSize(PHONE);
  const reports = await fakeReports(context, rows);
  const api = await fakeFamily(context, children, reports);
  api.days = [
    {
      date: day(),
      attendance: [
        { direction: 'CHECK_IN', occurred_at: `${day()}T05:45:00Z` },
        { direction: 'CHECK_OUT', occurred_at: `${day()}T12:30:00Z` },
      ],
      medications: [
        {
          id: '0198f2c4-7d1e-7abc-8def-000000000d01',
          authorization_id: '0198f2c4-7d1e-7abc-8def-000000000d02',
          child_id: LAYLA.id,
          medication_name: 'Augmentin',
          dose: '5 ml',
          route: 'بالفم',
          given_at: `${day()}T10:00:00Z`,
          given_by: { id: '', display_name: 'منى سالم' },
          note: null,
        },
      ],
    },
  ];
  return { api, reports };
}

test('PAR-001: a day shows arrival, doses, activities, photos and the report, on the clock of the nursery', async ({
  page,
  context,
}) => {
  await asParent(context, page, [published(1, day()), published(2, day(1))]);
  await page.goto('/parent');
  const main = page.locator('main');
  await expect(main.getByRole('heading', { level: 2 })).toHaveText(['اليوم', 'أمس']);
  const today = main.locator('section').first();
  // Egypt is two hours ahead in winter and three in summer.
  await expect(today).toContainText(/وصل \D*0?[78]:45/);
  await expect(today).toContainText(/انصرف \D*1[45]:30/);
  await expect(today).toContainText('أخذ الدواء: Augmentin، 5 ml');
  await expect(today).toContainText('الفطور، أكل معظم الوجبة');
  await expect(today).toContainText('اعتمدت التقرير: منى سالم');
  await today.getByRole('link', { name: 'قراءة التقرير كاملًا' }).click();
  await expect(page).toHaveURL(`/parent/reports/${LAYLA.id}?date=${day()}`);
  await expect(page.getByTestId('report')).toContainText(TEXT.ar!);
});

test('an unpublished day shows what is known, and says when the rest comes', async ({
  page,
  context,
}) => {
  await asParent(context, page, [published(1, day(), { status: 'PENDING_REVIEW' })]);
  await page.goto('/parent');
  await expect(
    page.getByText('يظهر تقرير اليوم والأنشطة هنا بعد أن تعتمده المعلمة.'),
  ).toBeVisible();
  await expect(page.locator('main')).not.toContainText(TEXT.ar!);
  await page.goto(`/parent/reports/${LAYLA.id}?date=${day()}`);
  await expect(page.getByText('لم يُنشر تقرير لهذا اليوم.')).toBeVisible();
});

test('the chosen child stays chosen from the feed to the reports', async ({ page, context }) => {
  const { api } = await asParent(context, page, [published(1, day())]);
  api.days = [];
  await page.goto('/parent');
  await expect(page.getByRole('link', { name: 'قراءة التقرير كاملًا' })).toBeVisible();
  await page.getByRole('button', { name: 'عمر أحمد' }).click();
  await expect(page.getByText('ستظهر هنا أيام طفلك في الحضانة.')).toBeVisible();
  await page.getByRole('navigation', { name: 'التنقل الرئيسي' }).getByText('التقارير').click();
  await expect(page.getByRole('button', { name: 'عمر أحمد' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByText('تظهر التقارير هنا بعد تسجيل أنشطة اليوم.')).toBeVisible();
  await page.getByRole('button', { name: 'ليلى أحمد' }).click();
  await expect(
    page.locator('main').getByRole('link', { name: 'قراءة التقرير كاملًا' }),
  ).toBeVisible();
});

test('PAR-002: the photos open one after another, and no parent is offered a download', async ({
  page,
  context,
}) => {
  await asParent(context, page, [published(1, day())]);
  await page.goto(`/parent/reports/${LAYLA.id}?date=${day()}`);
  await page.getByRole('button', { name: /فتح الصورة \D*1\D* من \D*2/ }).click();
  const box = page.getByRole('dialog', { name: 'صور اليوم' });
  await expect(box.getByRole('img')).toBeVisible();
  await expect(box.getByRole('button', { name: 'الصورة السابقة' })).toBeDisabled();
  // Arabic reads from the right, so the left arrow goes on.
  await page.keyboard.press('ArrowLeft');
  await expect(box.getByRole('button', { name: 'الصورة التالية' })).toBeDisabled();
  await expect(box.getByRole('link')).toHaveCount(0);
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await expect(page.getByRole('button', { name: /فتح الصورة \D*1/ }).first()).toBeFocused();
});

test('QA-002: the browser asks for no photo that the API did not list', async ({
  page,
  context,
}) => {
  // Photo 3 exists on the day, but its consent was refused, so no answer names it.
  const { reports } = await asParent(context, page, [
    published(1, day()),
    published(2, day(1), { status: 'PENDING_REVIEW', media: [photo(3)] }),
  ]);
  const elsewhere: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (request.resourceType() === 'image' && url.host !== 'media.kinderflow.test') {
      if (url.origin !== new URL(page.url()).origin) elsewhere.push(url.href);
    }
  });
  await page.goto('/parent');
  await page
    .getByRole('button', { name: /فتح الصورة/ })
    .last()
    .click();
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto('/parent/reports');
  await expect(page.locator('main').getByRole('link')).toHaveCount(1);
  await page.goto(`/parent/reports/${LAYLA.id}?date=${day()}`);
  await expect(page.getByTestId('report').getByRole('button').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  const listed = [photoId(1), photoId(2), photoId(4)];
  expect(reports.media.length).toBeGreaterThan(0);
  expect(reports.media.filter((id) => !listed.includes(id))).toEqual([]);
  expect(elsewhere).toEqual([]);
});

test('PAR-003: a published report rings the bell, and its notification opens it', async ({
  page,
  context,
}) => {
  const { api } = await asParent(context, page, [published(1, day())]);
  const row = (n: number, type: string, data: object) => ({
    id: `0198f2c4-7d1e-7abc-8def-00000000e00${n}`,
    type,
    category: 'ATTENDANCE' as const,
    child: LAYLA,
    data: { ...data },
    read_at: null,
    acknowledged_at: null,
    created_at: new Date().toISOString(),
  });
  api.notifications = [
    row(1, 'ReportPublished', { child_id: LAYLA.id, date: day() }),
    row(2, 'SomethingNew', {}),
  ];
  await page.goto('/parent');
  await page.getByRole('link', { name: 'الإشعارات، إشعاران جديدان' }).click();
  await expect(page).toHaveURL('/parent/inbox');
  const rows = page.locator('main').getByRole('listitem');
  await expect(rows.first()).toContainText('جديد: التقرير اليومي جاهز: ليلى أحمد');
  await expect(rows.last()).toContainText('لديك إشعار جديد من الحضانة.');
  // Reading them clears the bell, and they stay marked while the page is open.
  await expect(page.getByRole('link', { name: 'الإشعارات', exact: true })).toBeVisible();
  await expect(rows.first()).toContainText('جديد:');
  await expectAccessible(page);
  await rows.first().getByRole('link').click();
  await expect(page.getByTestId('report')).toContainText(TEXT.ar!);
});

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: feed, archive and report are accessible on a phone`, async ({
    page,
    context,
  }) => {
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    await asParent(context, page, [published(1, day()), published(2, day(1))]);
    const shot = async (name: string) => {
      await expectAccessible(page);
      if (process.env.KF_SHOTS) {
        await page.screenshot({ path: `${process.env.KF_SHOTS}/parent-${name}-${locale}.png` });
      }
    };
    await page.goto('/parent');
    await expect(page.locator('main section').first()).toBeVisible();
    await shot('feed');
    await page.goto('/parent/reports');
    await expect(page.locator('main').getByRole('link')).toHaveCount(2);
    await shot('archive');
    await page.goto(`/parent/reports/${LAYLA.id}?date=${day()}`);
    await expect(page.getByTestId('report')).toBeVisible();
    await shot('report');
  });
}
