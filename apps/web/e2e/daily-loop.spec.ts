/**
 * KF-S4-QA-003: a day from the classroom to the family. The teacher logs, reads the
 * draft, approves it, and the parent reads the same report on another device.
 */
import { expect, test, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { dayIn } from '../lib/attendance/view';
import { fakeActivities } from './activity-api';
import { child, fakeAttendance } from './attendance-api';
import { fakeFamily } from './family-api';
import { TIMEZONE, fakeReports, photo, photoId, report, reportId } from './reports-api';
import { readyForOffline, signIn } from './support';

const PHONE = { width: 390, height: 844 };
const COPY = {
  ar: {
    name: 'ليلى أحمد',
    lunch: 'الغداء',
    most: 'معظمها',
    save: 'حفظ: ليلى أحمد',
    reports: 'التقارير',
    log: 'تسجيل',
    preview: 'معاينة ثم اعتماد',
    approve: 'اعتماد ونشر',
    bell: 'الإشعارات، إشعار جديد واحد',
    ready: 'التقرير اليومي جاهز: ليلى أحمد',
    signed: 'اعتمدت التقرير: منى سالم',
    open: /فتح الصورة/,
    logged: 'الغداء، أكل معظم الوجبة',
    details: 'تفاصيل',
    dayLog: /كل تسجيلات اليوم/,
    correct: /^تصحيح/,
    dose: 'إعطاء دواء، \u2068Panadol\u2069، \u20685 ml\u2069',
  },
  en: {
    name: 'Layla Ahmed',
    lunch: 'Lunch',
    most: 'Most',
    save: 'Save: Layla Ahmed',
    reports: 'Reports',
    log: 'Log',
    preview: 'Preview and approve',
    approve: 'Approve and publish',
    bell: 'Notifications, 1 new',
    ready: 'Daily report ready: Layla Ahmed',
    signed: 'Approved by منى سالم',
    open: /Open photo/,
    logged: 'Lunch, ate most of it',
    details: 'Details',
    dayLog: /All of today's entries/,
    correct: /^Correct/,
    dose: 'Medication given, \u2068Panadol\u2069, \u20685 ml\u2069',
  },
} as const;

const LAYLA = child(1, 'ليلى أحمد', 'Layla Ahmed', {
  today: {
    state: 'present',
    last_event: {
      event_id: photoId(90),
      direction: 'CHECK_IN',
      occurred_at: new Date().toISOString(),
    },
  },
});

/** The words on the screen, without how they are laid out. */
const wordsOf = async (page: Page) =>
  (await page.getByTestId('report').innerText()).replace(/\s+/g, ' ').trim();

for (const locale of ['ar', 'en'] as const) {
  for (const offline of [false, true]) {
    test(`${locale}${offline ? ', logged without a network' : ''}: from the classroom to the family`, async ({
      browser,
    }) => {
      const copy = COPY[locale];
      const started = Date.now();
      const cookie = { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' };
      const device = async () => {
        const context = await browser.newContext({ viewport: PHONE });
        await context.addCookies([cookie]);
        return { context, page: await context.newPage() };
      };
      const shot = async (page: Page, name: string) => {
        if (process.env.KF_SHOTS && !offline) {
          await page.screenshot({ path: `${process.env.KF_SHOTS}/loop-${name}-${locale}.png` });
        }
      };

      const teacher = await device();
      await signIn(teacher.context, 'TEACHER');
      await fakeAttendance(teacher.context, [LAYLA]);
      const log = await fakeActivities(teacher.context, [LAYLA]);
      const reports = await fakeReports(teacher.context, []);

      const parent = await device();
      await signIn(parent.context, 'PARENT');
      const ownMedia = await fakeReports(parent.context, []);
      const family = await fakeFamily(parent.context, [LAYLA], reports);

      // 1. The teacher logs lunch.
      const { page } = teacher;
      await page.goto('/teacher/log');
      const tile = page.locator('[data-child]', { hasText: copy.name });
      await expect(tile).toBeVisible();
      if (offline) {
        await readyForOffline(page, '/teacher/log');
        await teacher.context.setOffline(true);
        await page.reload();
      }
      await tile.click();
      await page.getByRole('button', { name: copy.details, exact: true }).click();
      await page.getByRole('button', { name: copy.lunch, exact: true }).click();
      await page.getByRole('button', { name: copy.most, exact: true }).click();
      await shot(page, '1-log');
      await page.getByRole('button', { name: copy.save, exact: true }).click();
      if (offline) {
        await page.waitForTimeout(500);
        expect(log.sent).toEqual([]);
        await teacher.context.setOffline(false);
      }
      await expect.poll(() => log.entries.length, { timeout: 20_000 }).toBe(1);

      // Until the approval it can be corrected. A dose never can.
      const [lunch] = log.entries;
      const dose = {
        ...lunch!,
        id: photoId(70),
        type: 'MEDICATION_ADMIN' as const,
        payload: {
          administration_id: photoId(71),
          medication_name: 'Panadol',
          dose: '5 ml',
          route: 'ORAL',
        },
        can_edit: false,
      };
      log.entries = [...log.entries, dose];
      await page.reload();
      await page.getByRole('button', { name: copy.dayLog }).click();
      await expect(page.getByRole('dialog')).toContainText(copy.dose);
      await expect(page.getByRole('button', { name: copy.correct })).toHaveCount(1);
      await page.keyboard.press('Escape');
      log.entries = [lunch!];

      // 2. The server drafts from what was logged. Nothing has reached the family.
      const date = dayIn(TIMEZONE, Date.now());
      reports.write = () => ({
        ar: 'أكلت ليلى معظم الغداء اليوم.',
        en: 'Layla ate most of her lunch today.',
      });
      reports.rows = [
        report(1, LAYLA, {
          date,
          classroom_id: LAYLA.classroom_id ?? '',
          activities: log.entries,
          content: reports.write(log.entries),
          media: [photo(1)],
        }),
      ];
      await parent.page.goto('/parent');
      await expect(parent.page.locator('main')).not.toContainText(copy.logged);
      expect(ownMedia.media).toEqual([]);

      // 3. The teacher reads the draft, looks at what the family gets, and approves.
      await page.getByRole('navigation').getByRole('link', { name: copy.reports }).click();
      await page.getByRole('link', { name: copy.name }).click();
      await expect(page).toHaveURL(`/teacher/reports/${reportId(1)}`);
      await page.getByTestId('end-of-text').evaluate((end) => {
        end.scrollIntoView({ block: 'center' });
      });
      await page.getByRole('button', { name: copy.preview }).click();
      const promised = await wordsOf(page);
      expect(promised).toContain(copy.logged);
      await shot(page, '2-preview');
      await page.getByRole('button', { name: copy.approve }).click();
      await expect(page).toHaveURL('/teacher/reports');
      expect(reports.published()).toHaveLength(1);

      // What was approved can no longer be corrected (FL-07), and the log says so at once.
      log.frozen = true;
      await page.getByRole('navigation').getByRole('link', { name: copy.log }).click();
      await page.getByRole('button', { name: copy.dayLog }).click();
      await expect(page.getByRole('dialog')).toContainText(copy.logged);
      await expect(page.getByRole('button', { name: copy.correct })).toHaveCount(0);

      // 4. The notification leads the parent to the report.
      family.notifications = [
        {
          id: photoId(80),
          type: 'ReportPublished',
          category: 'ATTENDANCE',
          child: { id: LAYLA.id, name: LAYLA.name },
          data: { child_id: LAYLA.id, report_id: reportId(1), date },
          read_at: null,
          acknowledged_at: null,
          created_at: new Date().toISOString(),
        },
      ];
      await parent.page.reload();
      await expect(parent.page.locator('main')).toContainText(copy.logged);
      await shot(parent.page, '3-feed');
      await parent.page.getByRole('link', { name: copy.bell }).click();
      await parent.page.getByRole('link', { name: copy.ready }).click();

      // FE-TCH-002 AC2: word for word what the teacher approved, and who approved it.
      await expect(parent.page.getByTestId('report')).toBeVisible();
      expect(await wordsOf(parent.page)).toBe(`${promised} ${copy.signed}`);
      await parent.page.getByRole('button', { name: copy.open }).click();
      await expect(parent.page.getByRole('dialog').getByRole('img')).toBeVisible();
      await parent.page.keyboard.press('Escape');
      await shot(parent.page, '4-report');
      expect(new Set(ownMedia.media)).toEqual(new Set([photoId(1)]));

      test.info().annotations.push({ type: 'runtime', description: `${Date.now() - started} ms` });
      console.log(`daily loop ${locale}${offline ? ' offline' : ''}: ${Date.now() - started} ms`);
      await Promise.all([teacher.context.close(), parent.context.close()]);
    });
  }
}
