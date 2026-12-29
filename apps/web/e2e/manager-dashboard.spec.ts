/** KF-S7-FE-004: one inbox for everything that waits for a branch manager, and their first page. */
import type { components } from '@kf/contracts';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { analyticsAnswer } from './analytics-api';
import { BRANCH, LAYLA, ROOM, defaults, fakeChildren, pickup } from './children-api';
import { incident, minutesAgo } from './incidents-api';
import { expectAccessible, problem, signIn } from './support';

type Schemas = components['schemas'];
const id = (n: number) => `0198f2c4-7d1e-7abc-8def-0000004a0${String(n).padStart(3, '0')}`;
const LAYLA_REF = { id: LAYLA, name: { ar: 'ليلى أحمد', en: 'Layla Ahmed' } };
const STAFF = { id: id(9), display_name: 'هدى سمير' };
const DAY = 24 * 60;

const day: Schemas['AttendanceDay'] = {
  id: id(1),
  child: LAYLA_REF,
  branch_id: BRANCH,
  classroom_id: ROOM,
  date: '2026-12-20',
  status: 'OPEN',
  needs_review: false,
  state: 'present',
  entries: [],
};

const review: Schemas['AttendanceReviewItem'] = {
  day,
  event: {
    id: id(2),
    client_event_id: id(2),
    direction: 'CHECK_OUT',
    occurred_at: minutesAgo(30),
    device_recorded_at: minutesAgo(30),
    device_id: null,
    sync_status: 'PENDING_REVIEW',
    review_code: 'PICKUP_NOT_AUTHORIZED',
    duplicate_of: null,
    pickup_person: { id: null, full_name: 'حسن محمود' },
    blocked_at_gate: false,
    late_by_minutes: null,
    note: null,
    recorded_by: STAFF,
    submitted_by: null,
    is_decided: false,
    created_at: minutesAgo(20),
  },
};

const amendment: Schemas['AttendanceAmendmentItem'] = {
  day,
  amendment: {
    id: id(3),
    attendance_day_id: day.id,
    kind: 'ADD',
    entry_id: null,
    direction: 'CHECK_IN',
    occurred_at: minutesAgo(5 * 60),
    pickup_person: null,
    reason: 'نسي الموظف التسجيل',
    status: 'PENDING',
    requested_by: STAFF,
    decided_by: null,
    decided_at: null,
    decision_note: null,
    created_at: minutesAgo(3 * 60),
  },
};

const announcement: Schemas['Announcement'] = {
  id: id(4),
  status: 'DRAFT',
  audience: { branch_id: BRANCH, classroom_id: null },
  content: { ar: { title: 'رحلة الخميس', body: 'نزور حديقة الحيوان.' } },
  author: { id: STAFF.id, name: STAFF.display_name },
  follows_id: null,
  published_at: null,
  created_at: minutesAgo(3 * DAY),
} as unknown as Schemas['Announcement'];

const medicine: Schemas['MedicationAuthorization'] = {
  id: id(5),
  child: LAYLA_REF,
  branch_id: BRANCH,
  medication_name: 'باراسيتامول',
  dose: '5 مل',
  route: 'بالفم',
  window_start: '11:00',
  window_end: '12:00',
  valid_from: '2026-12-20',
  valid_until: '2099-01-01',
  instructions: null,
  status: 'PENDING',
  signature: { signed_name: 'منى سالم', signed_at: minutesAgo(120), on_paper: false },
  revoke_reason: null,
  version: 1,
  created_at: minutesAgo(120),
} as unknown as Schemas['MedicationAuthorization'];

const presence: Schemas['BranchPresence'] = {
  branch_id: BRANCH,
  generated_at: '2026-12-20T08:15:00Z',
  children_present: 17,
  late_pickups_today: 1,
  classrooms: [
    {
      classroom_id: ROOM,
      name: { ar: 'العصافير', en: 'Sparrows' },
      children_enrolled: 20,
      children_present: 17,
      staff_assigned: 2,
      children_per_staff: 8.5,
      children: [],
    },
  ],
};

type Answer = Parameters<typeof fakeChildren>[2];

async function fakeManager(context: BrowserContext, first: NonNullable<Answer> = () => undefined) {
  await signIn(context, 'BRANCH_MANAGER');
  const lists: Record<string, unknown[]> = {
    '/attendance-reviews': [review],
    '/attendance-amendments': [amendment],
    '/announcements': [announcement],
    '/incidents': [incident(1, { severity: 'SERIOUS', review: { filed_at: minutesAgo(90) } })],
  };
  const data = defaults();
  data.medications = [medicine];
  data.pickups = [pickup('سارة سالم', 'pending_approval', { updated_at: minutesAgo(2 * DAY) })];
  const api = await fakeChildren(context, data, (call) => {
    const { method, path } = call;
    const taken = first(call) ?? analyticsAnswer(call, { money: false, alerts: [] });
    if (taken) return taken;
    if (method === 'GET' && lists[path]) {
      return { json: { data: lists[path], meta: { limit: 25, next_cursor: null } } };
    }
    if (path === `/branches/${BRANCH}/presence`) return { json: { data: presence } };
    if (path.endsWith('/presence')) {
      return { json: { data: { ...presence, children_present: 0, classrooms: [] } } };
    }
    return undefined;
  });
  return { api, lists };
}

const KINDS = [
  ['أحداث حضور للمراجعة', 'حسن محمود', 'منذ 20 دقيقة'],
  ['حوادث للمراجعة', 'سقطت من الأرجوحة', 'منذ ساعة'],
  ['أدوية', 'باراسيتامول', 'منذ ساعتين'],
  ['استلام الأطفال', 'سارة سالم', 'منذ يومين'],
  ['تصحيحات الحضور', 'نسي الموظف التسجيل', 'منذ 3 ساعات'],
  ['إعلانات للنشر', 'رحلة الخميس', 'منذ 3 أيام'],
] as const;
const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

test('every kind that waits is in the inbox with its age', async ({ page, context }) => {
  await fakeManager(context);
  await page.goto('/console/approvals');
  for (const [name, content, age] of KINDS) {
    await expect(section(page, name)).toContainText(content);
    await expect(section(page, name)).toContainText(age);
  }
  await expect(
    page.getByRole('navigation', { name: 'بانتظار قرارك' }).getByRole('link'),
  ).toHaveCount(6);
  await expectAccessible(page);
});

test('a decision takes the entry, its section and its count away', async ({ page, context }) => {
  const { api, lists } = await fakeManager(context);
  await page.goto('/console/approvals');
  const corrections = section(page, 'تصحيحات الحضور');
  const approve = corrections.getByRole('button', { name: /^موافقة/ });
  await expect(approve).toBeVisible();
  lists['/attendance-amendments'] = [];
  await approve.click();
  await expect(corrections).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(
    page.getByRole('navigation', { name: 'بانتظار قرارك' }).getByRole('link'),
  ).toHaveCount(5);
  expect(api.writes.map(({ path }) => path)).toEqual([`/attendance-amendments/${id(3)}/approve`]);
});

test('the first page counts what waits, leads to it, and shows the day', async ({
  page,
  context,
}) => {
  await fakeManager(context);
  await page.goto('/console');
  const waiting = page.getByRole('navigation', { name: 'بانتظار قرارك' });
  await expect(waiting.getByRole('link')).toHaveCount(6);
  const branch = page.locator('section').filter({ hasText: 'اليوم في مدينة نصر' });
  await expect(branch).toContainText(/17\u2069 من \u206620/);
  await expect(branch.getByRole('row', { name: /العصافير/ })).toContainText('8.5');
  await expect(branch).toContainText('آخر تحديث 10:15');
  await expectAccessible(page);
  await waiting.getByRole('link', { name: /إعلانات للنشر/ }).click();
  await expect(page).toHaveURL('/console/approvals#announcements');
  await expect(page.getByRole('heading', { name: 'إعلانات للنشر' })).toBeInViewport();
});

test('a list that cannot be read is never shown as empty', async ({ page, context }) => {
  await fakeManager(context, ({ path }) =>
    path === '/attendance-reviews' ? problem(403, 'PERMISSION_DENIED') : undefined,
  );
  await page.goto('/console');
  await expect(page.locator('main').getByRole('alert')).toContainText('تعذّر تحميل بعض القوائم');
  await page.getByRole('link', { name: 'فتح الموافقات' }).click();
  await expect(section(page, 'أحداث حضور للمراجعة')).toContainText('trace-from-server');
});

for (const locale of ['ar', 'en'] as const) {
  for (const width of [390, 1280]) {
    test(`${locale}: both pages fit ${width}px`, async ({ page, context }) => {
      await context.addCookies([
        { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
      ]);
      await page.setViewportSize({ width, height: 844 });
      await fakeManager(context);
      for (const [name, path] of [
        ['dashboard', '/console'],
        ['approvals', '/console/approvals'],
      ] as const) {
        await page.goto(path);
        await expect(page.locator('main nav').getByRole('link').first()).toBeVisible();
        await expectAccessible(page);
        if (process.env.KF_SHOTS) {
          await page.screenshot({
            path: `${process.env.KF_SHOTS}/manager-${name}-${width}-${locale}.png`,
            fullPage: true,
          });
        }
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBe(0);
      }
    });
  }
}
