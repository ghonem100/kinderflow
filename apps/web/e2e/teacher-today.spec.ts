/** KF-S3-FE-TCH-001 and 002: the classroom roster, and check-in from it. */
import { expect, test, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { fakeActivities } from './activity-api';
import {
  LAYLA,
  MOON_ROOM,
  OMAR,
  child,
  childId,
  fakeAttendance,
  storedEvents,
} from './attendance-api';
import { expectAccessible, readyForOffline, signIn } from './support';

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 1024, height: 768 };
const tile = (page: Page, name: string) => page.locator('[data-child]', { hasText: name });
const confirm = (page: Page) => page.getByRole('button', { name: 'تسجيل الحضور', exact: true });

test.beforeEach(async ({ context, page }) => {
  await signIn(context, 'TEACHER');
  await fakeActivities(context, []);
  await page.setViewportSize(PHONE);
});

test('TCH-001: shows who is in, and the summary counts them', async ({ page, context }) => {
  const here = child(3, 'سليم نادر', 'Selim Nader', {
    today: {
      state: 'present',
      last_event: {
        event_id: childId(9),
        direction: 'CHECK_IN',
        occurred_at: new Date().toISOString(),
      },
    },
  });
  await fakeAttendance(context, [LAYLA, OMAR, here]);
  await page.goto('/teacher');
  await expect(tile(page, 'سليم نادر')).toContainText('موجود');
  await expect(tile(page, 'ليلى أحمد')).toContainText('لم يصل بعد');
  await expect(tile(page, 'عمر خالد')).toContainText('فول سوداني');
  await expect(page.getByText(/الحاضرون:.*1.*من.*3/)).toBeVisible();
  await expect(page.getByText('كل شيء متزامن')).toBeVisible();

  // Going home is the gate's work.
  await tile(page, 'سليم نادر').click();
  await expect(page.getByText('يُسجَّل الانصراف عند البوابة')).toBeVisible();
  await expect(confirm(page)).toHaveCount(0);
});

test('TCH-002: two taps check a child in, and the button is under the thumb', async ({
  page,
  context,
}) => {
  const api = await fakeAttendance(context);
  await page.goto('/teacher');
  await tile(page, 'ليلى أحمد').click();
  const box = await confirm(page).boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(56);
  expect(box?.y).toBeGreaterThan(PHONE.height * 0.4);
  await confirm(page).click();
  await expect(tile(page, 'ليلى أحمد')).toContainText('موجود');
  await expect(tile(page, 'ليلى أحمد')).toBeFocused();
  await expect(page.getByText('تم تسجيل حضور ليلى أحمد')).toBeVisible();
  await expect.poll(() => api.applied.map(({ child_id }) => child_id)).toEqual([LAYLA.id]);
});

test('TCH-002: a health alert must be read first, as at the gate', async ({ page, context }) => {
  const api = await fakeAttendance(context);
  await page.goto('/teacher');
  await tile(page, 'عمر خالد').click();
  await expect(confirm(page)).toBeDisabled();
  await page.getByRole('checkbox', { name: 'قرأت التنبيهات الصحية' }).check();
  await confirm(page).click();
  await expect(tile(page, 'عمر خالد')).toContainText('موجود');
  await expect
    .poll(() => api.applied[0]?.acknowledged_alert_ids)
    .toEqual(OMAR.alerts.map(({ id }) => id));
});

test('TCH-001 and 002 without a network: the roster opens, and a check-in waits, then syncs', async ({
  page,
  context,
}) => {
  const api = await fakeAttendance(context);
  await page.goto('/teacher');
  await expect(tile(page, 'ليلى أحمد')).toBeVisible();
  await readyForOffline(page, '/teacher');
  await context.setOffline(true);
  await page.reload();
  await tile(page, 'ليلى أحمد').click();
  await confirm(page).click();
  await expect(tile(page, 'ليلى أحمد')).toContainText('في انتظار المزامنة');
  await expect(page.getByText(/محفوظ على هذا الجهاز/)).toBeVisible();
  expect(await storedEvents(page, 'teacher')).toHaveLength(1);

  await context.setOffline(false);
  await expect.poll(() => api.applied.length).toBe(1);
  await expect(tile(page, 'ليلى أحمد')).not.toContainText('في انتظار المزامنة');
  await expect.poll(() => storedEvents(page, 'teacher')).toEqual([]);
});

test('a teacher of two classrooms sees one at a time', async ({ page, context }) => {
  const api = await fakeAttendance(context, [
    LAYLA,
    child(4, 'مريم فؤاد', 'Mariam Fouad', { classroom_id: MOON_ROOM }),
  ]);
  api.classrooms = [...api.classrooms, { id: MOON_ROOM, name: { ar: 'فصل القمر', en: 'Moon' } }];
  await page.goto('/teacher');
  await expect(tile(page, 'ليلى أحمد')).toBeVisible();
  await expect(tile(page, 'مريم فؤاد')).toHaveCount(0);
  await page.getByLabel('الفصل').selectOption({ label: 'فصل القمر' });
  await expect(tile(page, 'مريم فؤاد')).toBeVisible();
  await expect(tile(page, 'ليلى أحمد')).toHaveCount(0);
});

test('an empty classroom says so', async ({ page, context }) => {
  await fakeAttendance(context, []);
  await page.goto('/teacher');
  await expect(page.getByText('لا يوجد أطفال في هذا الفصل بعد')).toBeVisible();
});

for (const locale of ['ar', 'en'] as const) {
  for (const [name, size] of Object.entries({ phone: PHONE, tablet: TABLET })) {
    test(`${locale}: roster and check-in are accessible on a ${name}`, async ({
      page,
      context,
    }) => {
      await context.addCookies([
        { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
      ]);
      await page.setViewportSize(size);
      await fakeAttendance(context);
      await page.goto('/teacher');
      const first = tile(page, OMAR.name[locale]);
      await expect(first).toBeVisible();
      await expectAccessible(page);
      if (process.env.KF_SHOTS)
        await page.screenshot({ path: `${process.env.KF_SHOTS}/teacher-1-${name}-${locale}.png` });
      await first.click();
      await expect(page.getByRole('checkbox')).toBeVisible();
      await expectAccessible(page);
      if (process.env.KF_SHOTS)
        await page.screenshot({ path: `${process.env.KF_SHOTS}/teacher-2-${name}-${locale}.png` });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBe(0);
    });
  }
}
