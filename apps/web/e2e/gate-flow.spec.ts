/** KF-S3-FE-GATE-002 to 005 acceptance: identify, check in, check out, refuse. */
import { expect, test, type Page } from '@playwright/test';
import {
  LAYLA,
  OMAR,
  PEANUTS,
  child,
  childId,
  fakeAttendance,
  inGateMode,
  pickup,
  pickupId,
} from './attendance-api';
import { expectAccessible, signIn } from './support';

test.use({ viewport: { width: 1024, height: 768 } });

const PRESENT = {
  state: 'present',
  last_event: { event_id: 'x', direction: 'CHECK_IN', occurred_at: new Date().toISOString() },
} as const;
const search = (page: Page) => page.getByRole('textbox', { name: 'اسم الطفل' });
const flash = (page: Page, text: string) => page.getByText(text, { exact: true });
const takeover = (page: Page) => page.getByRole('alertdialog');

async function open(page: Page, name: string): Promise<void> {
  await search(page).fill(name);
  await page.getByRole('listitem').getByRole('button').first().click();
}

const noScroll = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
  );

test.beforeEach(async ({ context }) => {
  await signIn(context, 'RECEPTIONIST');
  await inGateMode(context);
});

test('GATE-002: finds children by either name, with large photo rows', async ({
  page,
  context,
}) => {
  await fakeAttendance(context, [
    ...Array.from({ length: 11 }, (_, n) => child(n + 10, `أحمد ${n}`, `Ahmed ${n}`)),
    LAYLA,
    OMAR,
  ]);
  await page.goto('/gate');
  await expect(search(page)).toBeFocused();
  await expect(page.locator('header')).toContainText('فرع المعادي');
  await search(page).fill('ا');
  await expect(page.getByRole('listitem')).toHaveCount(0);
  // Typed without the hamza.
  await search(page).fill('احمد');
  await expect(page.getByRole('listitem')).toHaveCount(8);
  await expect(page.getByText('يوجد 4 أطفال آخرين. اكتب حروفًا أكثر.')).toBeVisible();
  for (const row of await page.getByRole('listitem').all()) {
    expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(72);
  }
  expect(await noScroll(page)).toBe(0);
  await expectAccessible(page);
  await search(page).fill('layla');
  await search(page).press('Enter');
  await expect(page.getByRole('heading', { name: 'ليلى أحمد' })).toBeVisible();
});

test('GATE-002: a card opens its child, and a foreign card says so', async ({ page, context }) => {
  await fakeAttendance(context);
  await page.goto('/gate');
  await expect(page.locator('header')).toContainText('فرع المعادي');
  await search(page).pressSequentially(`KF1:${childId(99)}`);
  await expect(page.getByText('هذه البطاقة ليست لطفل في هذا الفرع.')).toBeVisible();
  await search(page).pressSequentially(`KF1:${LAYLA.id}`);
  await expect(page.getByRole('heading', { name: 'ليلى أحمد' })).toBeVisible();
});

test('GATE-003: a health alert must be acknowledged before check-in', async ({ page, context }) => {
  const api = await fakeAttendance(context);
  await page.goto('/gate');
  await open(page, 'عمر');
  const confirm = page.getByRole('button', { name: 'تسجيل الحضور' });
  await expect(page.getByText('فول سوداني')).toBeVisible();
  await expect(confirm).toBeDisabled();
  expect((await confirm.boundingBox())?.height).toBeGreaterThanOrEqual(72);
  expect(await noScroll(page)).toBe(0);
  await expectAccessible(page);

  await page.getByRole('checkbox', { name: 'قرأت التنبيهات الصحية' }).check();
  await confirm.click();
  await expect(flash(page, 'تم تسجيل حضور عمر خالد')).toBeVisible();
  await expect(search(page)).toBeFocused();
  await expect(flash(page, 'تم تسجيل حضور عمر خالد')).toBeHidden();
  await expect(page.locator('header')).toContainText('الحاضرون: 1');
  expect(api.applied).toMatchObject([
    { child_id: OMAR.id, direction: 'CHECK_IN', acknowledged_alert_ids: [PEANUTS.id] },
  ]);
});

test('GATE-003: an alert that the tablet did not have yet is read after check-in', async ({
  page,
  context,
}) => {
  const api = await fakeAttendance(context);
  await page.goto('/gate');
  await open(page, 'ليلى');
  api.children = [{ ...LAYLA, alerts: [PEANUTS] }];
  await page.getByRole('button', { name: 'تسجيل الحضور' }).click();
  await expect(page.getByText('تم تسجيل حضور ليلى أحمد. يوجد تنبيه صحي جديد:')).toBeVisible();
  await expect(page.getByRole('button', { name: 'فهمت' })).toBeDisabled();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'فهمت' }).click();
  await expect(search(page)).toBeVisible();
  expect(api.applied).toHaveLength(1);
});

test('BR-11: a child who is already in is not counted twice', async ({ page, context }) => {
  const api = await fakeAttendance(context);
  await page.goto('/gate');
  await open(page, 'ليلى');
  // Another tablet was faster.
  api.children = [{ ...LAYLA, today: PRESENT }, OMAR];
  await page.getByRole('button', { name: 'تسجيل الحضور' }).click();
  await expect(page.getByText(/الحضور مسجّل بالفعل الساعة/)).toBeVisible();
  expect(api.applied).toEqual([]);
});

test('GATE-004: only an approved person can be chosen', async ({ page, context }) => {
  const api = await fakeAttendance(context, [
    {
      ...LAYLA,
      today: PRESENT,
      pickups: [
        pickup(2, 'كريم أحمد', { status: 'pending_approval' }),
        pickup(3, 'نادية علي', { valid_until: '2020-01-01' }),
        pickup(1, 'سارة سالم'),
      ],
    },
  ]);
  api.late = true;
  await page.goto('/gate');
  await open(page, 'ليلى');
  await expect(page.getByRole('heading', { name: 'من سيستلم ليلى أحمد؟' })).toBeVisible();
  const kareem = page.getByRole('button', { name: /كريم أحمد/ });
  await expect(kareem).toBeDisabled();
  await expect(kareem).toContainText('لم تتم الموافقة بعد');
  await expect(page.getByRole('button', { name: /نادية علي/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'اختر من سيستلم الطفل' })).toBeDisabled();
  expect(await noScroll(page)).toBe(0);
  await expectAccessible(page);

  await page.getByRole('button', { name: /سارة سالم/ }).click();
  await page.getByRole('button', { name: 'تسليم الطفل إلى سارة سالم' }).click();
  await expect(flash(page, 'استلام متأخر، تم تسجيله')).toBeVisible();
  expect(api.applied).toMatchObject([{ direction: 'CHECK_OUT', pickup_person_id: pickupId(1) }]);
  expect(api.alarms).toEqual([]);
});

test('GATE-005: the refusal covers the screen and leaves only by its buttons', async ({
  page,
  context,
}) => {
  const api = await fakeAttendance(context, [{ ...LAYLA, today: PRESENT }]);
  await page.goto('/gate');
  await open(page, 'ليلى');
  await page.getByRole('button', { name: 'شخص آخر' }).click();
  expect(api.alarms).toEqual([]);
  await page.getByRole('textbox', { name: 'اسم الشخص، إن ذكره' }).fill('حسن');
  await page.getByRole('button', { name: 'رفض وتنبيه' }).click();

  await expect(takeover(page)).toBeVisible();
  await expect(takeover(page)).toContainText('لا تسلّم ليلى أحمد.');
  await expect(takeover(page).getByRole('button')).toHaveCount(1);
  await expect(takeover(page).getByRole('link', { name: /الاتصال بالمدير/ })).toHaveAttribute(
    'href',
    'tel:+201001234567',
  );
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await page.goBack();
  await expect(takeover(page)).toBeVisible();
  await page.reload();
  await expect(takeover(page)).toBeVisible();
  expect(await takeover(page).evaluate((node) => node.matches(':modal'))).toBe(true);

  await takeover(page).getByRole('button', { name: 'رجوع' }).click();
  await expect(search(page)).toBeVisible();
  expect(api.alarms).toMatchObject([{ blocked_at_gate: true, presented_person: 'حسن' }]);
  expect(api.applied).toEqual([]);
});

test('GATE-005: a permission withdrawn a moment ago also ends in the refusal', async ({
  page,
  context,
}) => {
  const api = await fakeAttendance(context, [{ ...LAYLA, today: PRESENT }]);
  await page.goto('/gate');
  await open(page, 'ليلى');
  await page.getByRole('button', { name: /سارة سالم/ }).click();
  api.children = [{ ...LAYLA, today: PRESENT, pickups: [] }];
  await page.getByRole('button', { name: 'تسليم الطفل إلى سارة سالم' }).click();
  await expect(takeover(page)).toContainText('سارة سالم');
  await takeover(page).getByRole('button', { name: 'رجوع' }).click();
  await expect(page.getByText('لا يوجد شخص مصرح له باستلام هذا الطفل.')).toBeVisible();
  expect(api.applied).toEqual([]);
});

test('GATE-005: an old pickup list warns before the hand-over', async ({ page, context }) => {
  await fakeAttendance(context, [{ ...LAYLA, today: PRESENT }]);
  await page.clock.install();
  await page.goto('/gate');
  await expect(page.locator('header')).toContainText('فرع المعادي');
  await context.setOffline(true);
  await open(page, 'ليلى');
  await expect(page.getByText('قد تكون قائمة المستلمين قديمة')).toHaveCount(0);
  await page.clock.fastForward('02:01:00');
  await expect(page.getByText('قد تكون قائمة المستلمين قديمة')).toBeVisible();
  await expect(page.getByRole('button', { name: 'اختر من سيستلم الطفل' })).toBeVisible();
});

// The other tests read Arabic. This one is for a tablet in English, left to right.
test('S8-QA-001: the whole gate in English: in, refused, out', async ({ page, context }) => {
  await context.addCookies([{ name: 'kf_locale', value: 'en', url: 'http://localhost:3101' }]);
  const api = await fakeAttendance(context, [{ ...LAYLA, pickups: [pickup(1, 'Sara Salem')] }]);
  const layla = async () => {
    await page.getByRole('textbox', { name: 'Child’s name' }).fill('layla');
    await page.getByRole('listitem').getByRole('button').first().click();
  };
  await page.goto('/gate');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await layla();
  await page.getByRole('button', { name: 'Check in' }).click();
  await expect(flash(page, 'Layla Ahmed is checked in')).toBeVisible();
  await expect(flash(page, 'Layla Ahmed is checked in')).toBeHidden();

  await layla();
  await expect(page.getByRole('heading', { name: 'Who is collecting Layla Ahmed?' })).toBeVisible();
  await page.getByRole('button', { name: 'Someone else' }).click();
  await page.getByRole('button', { name: 'Refuse and alert' }).click();
  await expect(takeover(page)).toContainText('Not authorized');
  await expectAccessible(page);
  await takeover(page).getByRole('button', { name: 'Back' }).click();

  await page.getByRole('button', { name: /Sara Salem/ }).click();
  expect(await noScroll(page)).toBe(0);
  await page.getByRole('button', { name: 'Hand over to Sara Salem' }).click();
  await expect
    .poll(() => api.applied.map(({ direction }) => direction))
    .toEqual(['CHECK_IN', 'CHECK_OUT']);
  expect(api.alarms).toHaveLength(1);
});
