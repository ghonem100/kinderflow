/** KF-S5-FE-002 and KF-S5-COMM-007: filing, the manager's review, and the family's confirmation. */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { LAYLA } from './children-api';
import { fakeIncidents, incident, incidentId, minutesAgo } from './incidents-api';
import { expectAccessible, signIn } from './support';

const PHONE = { width: 390, height: 844 };
const OMAR = '0198f2c4-7d1e-7abc-8def-0000000000c2';
const reached = {
  id: incidentId(800),
  guardian: { id: incidentId(801), name: 'منى سالم' },
  outcome: 'REACHED' as const,
  contacted_at: minutesAgo(20),
  note: null,
  recorded_by: { id: incidentId(901), display_name: 'سامي فؤاد' },
};
const recordOf = (surface: string, n: number) => `/${surface}/incidents/${incidentId(n)}`;
const asManager = async (context: BrowserContext, ...rows: ReturnType<typeof incident>[]) => {
  await signIn(context, 'BRANCH_MANAGER');
  return fakeIncidents(context, rows);
};
const openForm = async (page: Page) => {
  await page.getByRole('button', { name: 'تسجيل حادث' }).click();
  return page.getByRole('dialog', { name: 'تسجيل حادث' });
};

test('a teacher files one incident about two children, with a text for each family', async ({
  page,
  context,
}) => {
  await signIn(context, 'TEACHER');
  await page.setViewportSize(PHONE);
  const api = await fakeIncidents(context, []);
  await page.goto('/teacher/incidents');
  const form = await openForm(page);
  await form.getByLabel('نوع الحادث').selectOption('BITE');
  await form.getByRole('radio', { name: /^بسيط/ }).check();
  await form.getByRole('checkbox', { name: 'ليلى أحمد' }).check();
  await form.getByRole('checkbox', { name: 'عمر حسن' }).check();
  await expect(form.getByText('يصل إلى كل أسرة نص طفلها فقط.', { exact: false })).toBeVisible();
  const layla = form.getByRole('group', { name: 'ليلى أحمد' });
  const omar = form.getByRole('group', { name: 'عمر حسن' });
  await layla.getByLabel('ماذا حدث؟').fill('عضها عمر في ذراعها.');
  await omar.getByLabel('ماذا حدث؟').fill('عض طفلًا آخر أثناء اللعب.');
  await expectAccessible(page);

  // The server finds the other child's name, and the message is beside that text.
  await form.getByRole('button', { name: 'إرسال للمراجعة' }).click();
  await expect(layla.getByText('يذكر هذا النص طفلًا آخر. احذف اسمه.')).toBeVisible();
  await expect(layla.getByLabel('ماذا حدث؟')).toBeFocused();
  await layla.getByLabel('ماذا حدث؟').fill('عضها طفل آخر في ذراعها.');
  await form.getByRole('button', { name: 'إرسال للمراجعة' }).click();
  await expect(form).toHaveCount(0);

  const [first, second] = api.sent();
  expect(second?.body).toMatchObject({
    type: 'BITE',
    severity: 'MINOR',
    children: [
      { child_id: LAYLA, description: 'عضها طفل آخر في ذراعها.' },
      { child_id: OMAR, description: 'عض طفلًا آخر أثناء اللعب.' },
    ],
  });
  // Another text is another request; the same one would keep its key.
  expect(second?.headers['idempotency-key']).not.toBe(first?.headers['idempotency-key']);
  await expect(page.locator('main').getByRole('listitem')).toHaveCount(2);
});

test('the severity decides what is required', async ({ page, context }) => {
  await signIn(context, 'TEACHER');
  const api = await fakeIncidents(context, []);
  await page.goto('/teacher/incidents');
  const form = await openForm(page);
  const send = form.getByRole('button', { name: 'إرسال للمراجعة' });
  await send.click();
  await expect(form.getByText('اختر طفلًا واحدًا على الأقل.')).toBeVisible();
  await form.getByLabel('نوع الحادث').selectOption('INJURY');
  await form.getByRole('checkbox', { name: 'ليلى أحمد' }).check();
  await form.getByLabel('ماذا حدث؟').fill('جرح في الجبهة.');
  await form.getByRole('radio', { name: /^خطير/ }).check();
  await expect(form.getByRole('status')).toContainText('اتصل بالأهل');
  await send.click();
  await expect(form.getByText('اكتب ما فعلته الحضانة.')).toBeVisible();
  expect(api.sent()).toEqual([]);

  // A minor one goes without it, and its record opens.
  await form.getByRole('radio', { name: /^بسيط/ }).check();
  await send.click();
  await expect(page).toHaveURL(recordOf('teacher', 500));
  expect(api.sent()).toHaveLength(1);
  // A teacher adds photos, and decides nothing.
  await expect(page.getByLabel('إضافة صورة إلى حادث ليلى أحمد')).toBeEnabled();
  await expect(page.getByRole('button', { name: /اعتماد|تصحيح|إغلاق|مكالمة/ })).toHaveCount(0);
});

test('an incident in the future is refused beside its time', async ({ page, context }) => {
  await signIn(context, 'TEACHER');
  const api = await fakeIncidents(context, []);
  await page.goto(`/teacher/children/${LAYLA}?tab=incidents`);
  const form = await openForm(page);
  // The child of the record is chosen already.
  await form.getByLabel('ماذا حدث؟').fill('سقطت.');
  await form.getByLabel('نوع الحادث').selectOption('FALL');
  await form.getByRole('radio', { name: /^بسيط/ }).check();
  await form.getByLabel('وقت الحادث').fill('2099-01-01T10:00');
  await form.getByRole('button', { name: 'إرسال للمراجعة' }).click();
  await expect(form.getByText('أدخل وقتًا خلال آخر 7 أيام، لا في المستقبل.')).toBeVisible();
  expect(api.sent()).toEqual([]);
});

test('the review queue shows how long each incident waits, and marks the late ones', async ({
  page,
  context,
}) => {
  await asManager(
    context,
    incident(1, { severity: 'SERIOUS', review: { filed_at: minutesAgo(130) } }),
    incident(2, { review: { filed_at: minutesAgo(130) } }),
    incident(3, { status: 'NOTIFIED' }),
  );
  await page.goto('/console/incidents');
  const rows = page.getByRole('tabpanel').getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('تأخرت المراجعة: منذ ساعتين');
  await expect(rows.last()).toContainText('منذ ساعتين');
  await expect(rows.last()).not.toContainText('تأخرت');
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'لم يؤكد الأهل الاطلاع' }).click();
  await expect(rows).toHaveCount(1);
});

test('the manager corrects a minor incident and approves the version that was read', async ({
  page,
  context,
}) => {
  const api = await asManager(context, incident(1));
  await page.goto(recordOf('console', 1));
  await page.getByRole('button', { name: 'تصحيح البيانات' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('ماذا حدث؟').fill('سقطت من الأرجوحة.');
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(page.getByText('حُفظ التصحيح')).toBeVisible();
  await page.getByRole('button', { name: 'اعتماد وإبلاغ الأسرة' }).click();
  const ask = page.getByRole('alertdialog');
  await expect(ask).not.toContainText('لم تُسجَّل مكالمة');
  await ask.getByRole('button', { name: 'اعتماد وإبلاغ الأسرة' }).click();
  await expect(page.getByText('تم إبلاغ ولي الأمر')).toBeVisible();
  await expect(page.getByText('لم يؤكد أحد من الأهل الاطلاع بعد.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'تصحيح البيانات' })).toHaveCount(0);
  expect(api.sent()).toMatchObject([
    { method: 'PATCH', headers: { 'if-match': '"3"' }, body: { description: 'سقطت من الأرجوحة.' } },
    { path: `/incidents/${incidentId(1)}/approve`, headers: { 'if-match': '"4"' } },
  ]);
  // Only what changed was sent, so the seconds of the time stay.
  expect(Object.keys(api.sent()[0]?.body as object)).toEqual(['description']);
});

test('a serious incident closes only after a call that somebody answered', async ({
  page,
  context,
}) => {
  const api = await asManager(context, incident(1, { severity: 'SERIOUS', status: 'NOTIFIED' }));
  await page.goto(recordOf('console', 1));
  const close = page.getByRole('button', { name: 'إغلاق البلاغ' });
  await expect(close).toBeDisabled();
  await expect(page.getByRole('link', { name: /الاتصال بـ .*منى سالم/ })).toHaveAttribute(
    'href',
    'tel:+201012345678',
  );
  for (const [answer, enabled] of [
    ['لم يرد', false],
    ['تم الرد', true],
  ] as const) {
    await page.getByRole('button', { name: 'تسجيل مكالمة' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('radio', { name: answer }).check();
    await sheet.getByRole('button', { name: 'حفظ' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(close).toBeEnabled({ enabled });
  }
  await close.click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'إغلاق البلاغ' }).click();
  await expect(sheet.getByText('اكتب ملاحظة.')).toBeVisible();
  await sheet.getByLabel('ملاحظة الإغلاق').fill('زارت الأم الطبيب، والطفلة بخير');
  await sheet.getByRole('button', { name: 'إغلاق البلاغ' }).click();
  await expect(page.getByText('زارت الأم الطبيب، والطفلة بخير')).toBeVisible();
  await expect(page.locator('main').getByRole('button')).toHaveCount(0);
  expect(api.sent().map(({ path }) => path.split('/').at(-1))).toEqual([
    'contacts',
    'contacts',
    'close',
  ]);
});

test('approving a serious incident without a call warns first', async ({ page, context }) => {
  await asManager(context, incident(1, { severity: 'SERIOUS' }));
  await page.goto(recordOf('console', 1));
  await page.getByRole('button', { name: 'اعتماد وإبلاغ الأسرة' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('لم تُسجَّل مكالمة رد عليها الأهل.');
});

test('an owner reads the review and changes nothing', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  await fakeIncidents(context, [incident(1, { review: { contacts: [reached] } })]);
  await page.goto(recordOf('console', 1));
  await expect(page.getByText('سجّلها', { exact: false })).toBeVisible();
  await expect(page.locator('main').getByRole('button')).toHaveCount(0);
});

test('a parent finds the incident on the feed, reads it and confirms once', async ({
  page,
  context,
}) => {
  await signIn(context, 'PARENT');
  await page.setViewportSize(PHONE);
  const api = await fakeIncidents(
    context,
    [
      incident(1, { status: 'NOTIFIED', review: { contacts: [reached] } }),
      incident(2, { type: 'BITE' }),
    ],
    { family: true },
  );
  await page.goto('/parent');
  const notices = page.getByRole('list', { name: 'لم يؤكد الأهل الاطلاع' });
  await expect(notices.getByRole('listitem')).toHaveCount(1);
  await notices.getByRole('link').click();
  await expect(page).toHaveURL(recordOf('parent', 1));
  await expect(page.getByText('سقطت من الأرجوحة على ركبتها.')).toBeVisible();
  // What the nursery keeps for itself is not on the page.
  await expect(page.getByText('الاتصال بالأهل')).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'اطّلعت على التفاصيل' }).click();
  await expect(page.getByText('أكّدت الاطلاع')).toBeVisible();
  await expect(page.getByText('اطّلع عليه', { exact: false })).toContainText('منى سالم');
  await expect(page.getByRole('button', { name: 'اطّلعت على التفاصيل' })).toHaveCount(0);
  expect(api.sent()).toHaveLength(1);
  await page.goto('/parent');
  await expect(notices).toHaveCount(0);
  // One that waits for the approval does not exist for a family.
  await page.goto(recordOf('parent', 2));
  await expect(
    page.getByText('لم نجد هذا العنصر. ربما حُذف. ارجع إلى القائمة وحدّثها.'),
  ).toBeVisible();
});

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: the incident screens are accessible on a phone`, async ({ page, context }) => {
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize(PHONE);
    await asManager(
      context,
      incident(1, { severity: 'SERIOUS', review: { filed_at: minutesAgo(130) } }),
      incident(2),
    );
    const shot = async (name: string, fullPage = false) => {
      await expectAccessible(page);
      if (process.env.KF_SHOTS) {
        const path = `${process.env.KF_SHOTS}/incident-${name}-${locale}.png`;
        await page.screenshot({ path, fullPage });
      }
    };
    await page.goto('/console/incidents');
    await expect(page.getByRole('tabpanel').getByRole('listitem')).toHaveCount(2);
    await shot('queue');
    await page.getByRole('button', { name: /^(تسجيل حادث|Report an incident)$/ }).click();
    await page.getByRole('radio').last().check();
    await page.getByRole('checkbox').first().check();
    await shot('form');
    await page.goto(recordOf('console', 1));
    await expect(page.getByRole('link', { name: /01012345678|201012345678/ })).toBeVisible();
    await shot('record', true);
  });
}
