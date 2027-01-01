/** KF-S3-SYNC-005 on screen: the manager decides on what the server would not, and corrects days. */
import type { components } from '@kf/contracts';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { BRANCH, LAYLA, ROOM, fakeChildren, pickup } from './children-api';
import { expectAccessible, problem, signIn } from './support';

type Schemas = components['schemas'];
const PAGE = '/console/attendance';
const id = (n: number) => `0198f2c4-7d1e-7abc-8def-0000000e00${n}0`;
const staff = { id: id(9), display_name: 'هدى سمير' };
/** 07:42 and 14:05 in Cairo, which is two hours ahead in winter. */
const IN = '2026-12-20T05:42:00Z';
const OUT = '2026-12-20T12:05:00Z';

const day = (more: Partial<Schemas['AttendanceDay']> = {}): Schemas['AttendanceDay'] => ({
  id: id(1),
  child: { id: LAYLA, name: { ar: 'ليلى أحمد', en: 'Layla Ahmed' } },
  branch_id: BRANCH,
  classroom_id: ROOM,
  date: '2026-12-20',
  status: 'OPEN',
  needs_review: false,
  state: 'present',
  entries: [
    {
      id: id(2),
      direction: 'CHECK_IN',
      occurred_at: IN,
      pickup_person: null,
      late_by_minutes: null,
      is_amended: false,
    },
  ],
  ...more,
});

const event = (
  more: Partial<Schemas['AttendanceEventRecord']> = {},
): Schemas['AttendanceEventRecord'] => ({
  id: id(3),
  client_event_id: id(3),
  direction: 'CHECK_OUT',
  occurred_at: OUT,
  device_recorded_at: OUT,
  device_id: id(4),
  sync_status: 'PENDING_REVIEW',
  review_code: 'PICKUP_NOT_AUTHORIZED',
  duplicate_of: null,
  pickup_person: { id: null, full_name: 'حسن محمود' },
  blocked_at_gate: false,
  late_by_minutes: null,
  note: null,
  recorded_by: staff,
  submitted_by: null,
  is_decided: false,
  created_at: OUT,
  ...more,
});

const amendment: Schemas['AttendanceAmendment'] = {
  id: id(5),
  attendance_day_id: id(1),
  kind: 'CORRECT',
  entry_id: id(2),
  direction: 'CHECK_IN',
  occurred_at: '2026-12-20T06:10:00Z',
  pickup_person: null,
  reason: 'وصلت متأخرة',
  status: 'PENDING',
  requested_by: staff,
  decided_by: null,
  decided_at: null,
  decision_note: null,
  created_at: OUT,
};

async function fakeManager(context: BrowserContext) {
  await signIn(context, 'BRANCH_MANAGER');
  const lists = {
    '/attendance-reviews': [{ event: event(), day: day() }] as Schemas['AttendanceReviewItem'][],
    '/attendance-days': [day()],
    '/attendance-amendments': [{ amendment, day: day() }] as Schemas['AttendanceAmendmentItem'][],
  };
  const api = await fakeChildren(context);
  api.data.pickups = [pickup('سارة سالم', 'active')];
  api.answer = ({ method, path }) => {
    if (method === 'GET' && path in lists) {
      const data = lists[path as keyof typeof lists];
      return { json: { data, meta: { limit: 25, next_cursor: null } } };
    }
    if (method === 'POST' && path.includes('attendance-')) {
      if (path.endsWith('/review')) lists['/attendance-reviews'] = [];
      if (path.startsWith('/attendance-amendments')) lists['/attendance-amendments'] = [];
      return { json: { data: {} } };
    }
    return undefined;
  };
  return { api, lists };
}

const cards = (page: Page) =>
  page
    .getByRole('tabpanel')
    .locator('ul > li')
    .filter({
      has: page.getByRole('heading', { level: 3 }),
    });
const reason = (page: Page) => page.getByRole('dialog').getByLabel(/^السبب/);

test('an event stands beside what the server has, and accepting needs a reason', async ({
  page,
  context,
}) => {
  const { api } = await fakeManager(context);
  await page.goto(PAGE);
  await expect(cards(page)).toHaveCount(1);
  const card = cards(page).first();
  const device = card.locator('section', { hasText: 'من الجهاز' });
  await expect(device).toContainText('14:05');
  await expect(device).toContainText('حسن محمود');
  await expect(device).toContainText('هدى سمير');
  await expect(card.locator('section', { hasText: 'على الخادم' })).toContainText('07:42');
  await expect(card).toContainText('تأكد من مكان الطفل');

  await page.getByRole('button', { name: 'قبول: ليلى أحمد' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'قبول', exact: true }).click();
  await expect(page.getByText('اكتب السبب.')).toBeVisible();
  expect(api.writes).toEqual([]);
  await reason(page).fill('اتصلت بالأم وأكدت');
  await page.getByRole('dialog').getByRole('button', { name: 'قبول', exact: true }).click();
  await expect(page.getByText('لا يوجد ما ينتظر قرارًا.')).toBeVisible();
  expect(api.writes).toMatchObject([
    {
      path: `/attendance-events/${id(3)}/review`,
      body: { decision: 'accept', reason: 'اتصلت بالأم وأكدت' },
    },
  ]);
});

test('an attempt that the gate refused can be closed, never accepted', async ({
  page,
  context,
}) => {
  const { api, lists } = await fakeManager(context);
  lists['/attendance-reviews'] = [{ event: event({ blocked_at_gate: true }), day: day() }];
  await page.goto(PAGE);
  await expect(cards(page)).toContainText('وبقي الطفل في الحضانة');
  await expect(page.getByRole('button', { name: /^(قبول|تسجيل بشكل مختلف)/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'إغلاق الحالة: ليلى أحمد' }).click();
  await reason(page).fill('شخص غير معروف');
  await page.getByRole('dialog').getByRole('button', { name: 'إغلاق الحالة' }).click();
  await expect.poll(() => api.writes.length).toBe(1);
  expect(api.writes[0]?.body).toEqual({ decision: 'reject', reason: 'شخص غير معروف' });
});

test('recording it differently sends the time of the nursery, and who collected', async ({
  page,
  context,
}) => {
  const { api } = await fakeManager(context);
  await page.goto(PAGE);
  await page.getByRole('button', { name: 'تسجيل بشكل مختلف: ليلى أحمد' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByLabel(/التاريخ والوقت/)).toHaveValue('2026-12-20T14:05');
  await sheet.getByLabel(/التاريخ والوقت/).fill('2026-12-20T14:30');
  await sheet.getByLabel('اسم الشخص غير الموجود في القائمة').fill('');
  await reason(page).fill('الخالة هي من استلمتها');
  const send = sheet.getByRole('button', { name: 'تسجيل بشكل مختلف' });
  await send.click();
  await expect(sheet.getByText('اختر من استلم الطفل، أو اكتب اسمه.')).toBeVisible();
  await sheet.getByLabel('من استلم الطفل').selectOption({ label: 'سارة سالم' });
  await send.click();
  await expect.poll(() => api.writes.length).toBe(1);
  expect(api.writes[0]?.body).toEqual({
    decision: 'amend',
    direction: 'CHECK_OUT',
    occurred_at: '2026-12-20T12:30:00.000Z',
    pickup_person_id: api.data.pickups[0]?.id,
    reason: 'الخالة هي من استلمتها',
  });
});

test('a time that is left alone keeps its seconds', async ({ page, context }) => {
  const { api, lists } = await fakeManager(context);
  const at = '2026-12-20T12:05:41.250Z';
  lists['/attendance-reviews'] = [{ event: event({ occurred_at: at }), day: day() }];
  await page.goto(PAGE);
  await page.getByRole('button', { name: 'تسجيل بشكل مختلف: ليلى أحمد' }).click();
  await reason(page).fill('الاسم صحيح');
  await page.getByRole('dialog').getByRole('button', { name: 'تسجيل بشكل مختلف' }).click();
  await expect.poll(() => api.writes[0]?.body).toMatchObject({ occurred_at: at });
});

test('a decision that someone else took first is explained, and the list is renewed', async ({
  page,
  context,
}) => {
  const { api, lists } = await fakeManager(context);
  await page.goto(PAGE);
  const { answer } = api;
  api.answer = (call) =>
    call.method === 'POST' ? problem(409, 'STATE_TRANSITION_INVALID') : answer(call);
  await page.getByRole('button', { name: 'رفض: ليلى أحمد' }).click();
  await reason(page).fill('مكرر');
  await page.getByRole('dialog').getByRole('button', { name: 'رفض', exact: true }).click();
  await expect(
    page.getByText('تغيّرت الحالة ولم يعد هذا الإجراء ممكنًا. حدّث الصفحة لترى الحالة الآن.'),
  ).toBeVisible();
  lists['/attendance-reviews'] = [];
  await page.getByRole('dialog').getByRole('button', { name: 'إغلاق', exact: true }).click();
  await page.getByRole('button', { name: 'إغلاق دون حفظ' }).click();
  await expect(page.getByText('لا يوجد ما ينتظر قرارًا.')).toBeVisible();
});

test('BR-12: a forgotten check-out is added to a past day', async ({ page, context }) => {
  const { api, lists } = await fakeManager(context);
  lists['/attendance-days'] = [day({ status: 'CLOSED', needs_review: true })];
  await page.goto(`${PAGE}?tab=days`);
  await expect(cards(page)).toHaveCount(1);
  await page.getByLabel('اليوم', { exact: true }).fill('2026-12-20');
  await expect
    .poll(() =>
      api.calls
        .filter(({ path }) => path === '/attendance-days')
        .at(-1)
        ?.query.get('filter[date]'),
    )
    .toBe('2026-12-20');
  await expect(cards(page)).toContainText('لم يُسجَّل الانصراف');
  await cards(page).getByRole('button', { name: 'إضافة حركة' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByLabel('ما الذي حدث')).toHaveValue('CHECK_OUT');
  await expect(sheet.getByLabel(/التاريخ والوقت/)).toHaveValue('2026-12-20T12:00');
  await sheet.getByLabel(/التاريخ والوقت/).fill('2026-12-20T15:00');
  await sheet.getByLabel('اسم الشخص غير الموجود في القائمة').fill('الجدة');
  await reason(page).fill('نسي الموظف التسجيل');
  await sheet.getByRole('button', { name: 'حفظ التصحيح' }).click();
  await expect.poll(() => api.writes.length).toBe(1);
  expect(api.writes[0]).toMatchObject({
    path: `/attendance-days/${id(1)}/amendments`,
    body: {
      kind: 'ADD',
      direction: 'CHECK_OUT',
      occurred_at: '2026-12-20T13:00:00.000Z',
      presented_person: 'الجدة',
      reason: 'نسي الموظف التسجيل',
    },
  });
});

test('BR-12: a correction starts from the entry as it is', async ({ page, context }) => {
  const { api } = await fakeManager(context);
  await page.goto(`${PAGE}?tab=days`);
  await cards(page).getByRole('button', { name: 'تصحيح', exact: true }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByLabel('ما الذي حدث')).toHaveValue('CHECK_IN');
  await expect(sheet.getByLabel(/التاريخ والوقت/)).toHaveValue('2026-12-20T07:42');
  await sheet.getByLabel(/التاريخ والوقت/).fill('2026-12-20T07:30');
  await reason(page).fill('الساعة خطأ');
  await sheet.getByRole('button', { name: 'حفظ التصحيح' }).click();
  await expect
    .poll(() => api.writes[0]?.body)
    .toEqual({
      kind: 'CORRECT',
      entry_id: id(2),
      direction: 'CHECK_IN',
      occurred_at: '2026-12-20T05:30:00.000Z',
      reason: 'الساعة خطأ',
    });
});

test('BR-12: an entry is cancelled with a reason only', async ({ page, context }) => {
  const { api } = await fakeManager(context);
  await page.goto(`${PAGE}?tab=days`);
  await cards(page).getByRole('button', { name: 'إلغاء الحركة' }).click();
  await reason(page).fill('طفل آخر');
  await page.getByRole('dialog').getByRole('button', { name: 'إلغاء الحركة' }).click();
  await expect.poll(() => api.writes.length).toBe(1);
  expect(api.writes[0]?.body).toEqual({ kind: 'VOID', entry_id: id(2), reason: 'طفل آخر' });
});

test('BR-12: a request shows both times, and approving takes it off the list', async ({
  page,
  context,
}) => {
  const { api } = await fakeManager(context);
  await page.goto(`${PAGE}?tab=requests`);
  await expect(cards(page)).toContainText('07:42');
  await expect(cards(page)).toContainText('08:10');
  await expect(cards(page)).toContainText('وصلت متأخرة');
  await page.getByRole('button', { name: 'موافقة: ليلى أحمد' }).click();
  await expect(page.getByText('لا توجد طلبات منتظرة.')).toBeVisible();
  expect(api.writes[0]?.path).toBe(`/attendance-amendments/${id(5)}/approve`);
});

for (const locale of ['ar', 'en'] as const) {
  for (const width of [390, 1280]) {
    test(`${locale}: the three lists are accessible at ${width}px`, async ({ page, context }) => {
      await context.addCookies([
        { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
      ]);
      await page.setViewportSize({ width, height: 844 });
      await fakeManager(context);
      for (const tab of ['review', 'days', 'requests']) {
        await page.goto(`${PAGE}?tab=${tab}`);
        await expect(cards(page)).toHaveCount(1);
        await expectAccessible(page);
        if (process.env.KF_SHOTS) {
          await page.screenshot({
            path: `${process.env.KF_SHOTS}/manager-${tab}-${width}-${locale}.png`,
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

const person = (
  n: number,
  name: string,
  more: Partial<Schemas['SyncPickup']> = {},
): Schemas['SyncPickup'] => ({
  id: id(n),
  full_name: name,
  relationship: 'خال',
  national_id_masked: '•••• 4821',
  identity_descriptor: null,
  photo_media_id: null,
  photo_thumb_url: null,
  status: 'active',
  valid_until: null,
  ...more,
});
const rosterChild = (
  n: number,
  name: Schemas['LocalizedText'],
  more: Partial<Schemas['SyncChild']> = {},
): Schemas['SyncChild'] => ({
  id: `0198f2c4-7d1e-7abc-8def-${String(n).padStart(12, '0')}`,
  name,
  classroom_id: ROOM,
  alerts: [],
  photo_media_id: null,
  photo_thumb_url: null,
  today: { state: 'absent', last_event: null },
  pickups: [],
  ...more,
});

test('the list for the paper holds who may collect today, and prints alone', async ({
  page,
  context,
}) => {
  const { api } = await fakeManager(context);
  const others = api.answer;
  const state: Schemas['SyncState'] = {
    sync_token: 'token',
    full: true,
    generated_at: '2026-12-20T07:00:00Z',
    pickup_stale_after_minutes: 120,
    branch: {
      id: BRANCH,
      name: { ar: 'فرع المعادي', en: 'Maadi Branch' },
      phone: null,
      timezone: 'Africa/Cairo',
      closing_time: '16:00',
      late_pickup_grace_minutes: 15,
    },
    classrooms: [{ id: ROOM, name: { ar: 'العصافير', en: 'Birds' } }],
    children: [
      rosterChild(
        1,
        { ar: 'ليلى أحمد', en: 'Layla Ahmed' },
        {
          alerts: [{ id: id(8), category: 'ALLERGY', summary: 'فول سوداني' }],
          pickups: [
            person(5, 'سارة سالم'),
            person(6, 'حسن محمود', { status: 'pending_approval' }),
            person(7, 'منى علي', { valid_until: '2026-12-19' }),
            person(4, 'كريم فؤاد', { valid_until: '2026-12-20' }),
          ],
        },
      ),
      ...Array.from({ length: 40 }, (_, n) =>
        rosterChild(n + 2, { ar: `طفل ${n + 1}`, en: `Child ${n + 1}` }, { classroom_id: null }),
      ),
    ],
    removed_child_ids: [],
  };
  api.answer = (call) => (call.path === '/sync/state' ? { json: { data: state } } : others?.(call));
  await page.goto(PAGE);
  await page.getByRole('tab', { name: 'على الورق' }).click();
  const row = page.getByRole('row', { name: /ليلى أحمد/ });
  await expect(row).toContainText('سارة سالم');
  await expect(row).toContainText('فول سوداني');
  await expect(row).toContainText('كريم فؤاد');
  await expect(row).not.toContainText('حسن محمود');
  await expect(row).not.toContainText('منى علي');
  await expect(page.getByRole('row', { name: /طفل 7/ })).toContainText('اتصل بالوالدين');
  await expectAccessible(page);

  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(page.getByRole('row', { name: /ليلى أحمد/ })).toHaveCount(1);
  const pdf = await page.pdf({
    format: 'A4',
    ...(process.env.KF_PDF && { path: process.env.KF_PDF }),
  });
  // All of it, and not only what fits the window.
  expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1);
});
