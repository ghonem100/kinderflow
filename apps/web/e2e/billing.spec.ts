/** KF-S6-FE-001 and KF-S6-FE-002: the accountant's console and a month of invoices. */
import { expect, test } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import {
  CYCLE,
  OMAR,
  SNAPSHOT,
  assign,
  creditNote,
  draft,
  fakeBilling,
  invoiceId,
  issued,
  line,
  nursery,
  plan,
} from './billing-api';
import { LAYLA } from './children-api';
import { expectAccessible, signIn } from './support';

const OMAR_REF = { id: OMAR, name: { ar: 'عمر حسن', en: 'Omar Hassan' } };
const PHONE = { width: 390, height: 844 };

test('the accountant sees what is owed by age, and opens the invoices of one age', async ({
  page,
  context,
}) => {
  await signIn(context, 'ACCOUNTANT');
  await fakeBilling(context, {
    invoices: [
      issued(1, { status: 'OVERDUE', overdue_days: 5 }),
      issued(2, { child: OMAR_REF, status: 'OVERDUE', overdue_days: 40 }),
      issued(3, { child: OMAR_REF }),
    ],
  });
  await page.goto('/console');
  const panel = page.locator('section').filter({ hasText: 'المبالغ المستحقة' });
  await expect(panel.getByRole('row').nth(3)).toContainText('من 31 إلى 60 يومًا');
  await expectAccessible(page);
  await panel.getByRole('link', { name: 'من 31 إلى 60 يومًا' }).click();
  await expect(page).toHaveURL(/invoices\?bucket=days_31_60$/);
  const table = page.getByRole('table', { name: 'الفواتير' });
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table).toContainText('INV-2027-000002');
  await expect(table).toContainText('عمر حسن');
  await expectAccessible(page);

  await page.getByRole('button', { name: 'مسح التصفية' }).click();
  await expect(table.getByRole('row')).toHaveCount(4);
  await page.getByLabel('الحالة').selectOption('ISSUED');
  await expect(table.getByRole('row')).toHaveCount(2);
  // The filters are in the address, so a reload keeps them.
  await page.reload();
  await expect(table.getByRole('row')).toHaveCount(2);
});

test('the accountant gets no attendance and no record of a child', async ({ page, context }) => {
  await signIn(context, 'ACCOUNTANT');
  const api = await fakeBilling(context, { invoices: [issued(1)] });
  await page.goto('/console');
  await expect(page.getByRole('link', { name: 'الأطفال' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'الحضور' })).toHaveCount(0);
  for (const path of ['/console/attendance', `/console/children/${LAYLA}`, '/console/children']) {
    const answer = await page.goto(path);
    expect(answer?.status(), path).toBe(404);
  }
  expect(api.calls.some(({ path }) => /attendance|medical|pickup/.test(path))).toBe(false);
});

test('a month runs from the preview to issued invoices', async ({ page, context }) => {
  await signIn(context, 'ACCOUNTANT');
  const seed = nursery(8);
  const [first] = seed.children;
  delete (seed.assignments as Record<string, unknown>)[first!.id];
  const api = await fakeBilling(context, { ...seed, runStep: 3 });
  await page.goto(`/console/cycle?cycle=${CYCLE}`);

  // The child without a plan is named, and gets one here.
  const missing = page.getByRole('region', { name: 'طفل واحد بلا خطة رسوم' });
  await expect(missing).toContainText('طفل 001');
  await expectAccessible(page);
  await missing.getByRole('button', { name: 'تحديد خطة: طفل 001' }).click();
  const sheet = page.getByRole('dialog', { name: 'خطة رسوم طفل 001' });
  await expect(sheet.getByLabel('أول يوم')).toHaveValue('2027-01-01');
  await sheet.getByRole('button', { name: 'تحديد خطة' }).click();
  await expect(missing).toHaveCount(0);

  await page.getByRole('button', { name: /^إعداد/ }).click();
  await expect(page.getByRole('progressbar', { name: 'تم 3 من 8' })).toBeVisible();
  await expect(page.getByText('أُعدت 8 مسودات.', { exact: false })).toBeVisible();

  const drafts = page.getByRole('table', { name: 'مراجعة المسودات' });
  await expect(drafts.getByRole('row')).toHaveCount(9);
  await expectAccessible(page);
  await drafts.getByRole('checkbox', { name: 'طفل 002' }).uncheck();
  await page.getByRole('button', { name: /^إصدار 7/ }).click();
  const ask = page.getByRole('alertdialog');
  await expect(ask).toContainText('لا يمكن تعديلها بعد ذلك');
  await expectAccessible(page);
  await ask.getByRole('button', { name: /^إصدار 7/ }).click();
  await expect(drafts.getByRole('row')).toHaveCount(2);
  const [run, batch] = api.writes.slice(-2);
  expect(run).toMatchObject({ path: '/invoices/generate-cycle', body: { cycle_month: CYCLE } });
  expect(run!.headers['idempotency-key']).toBeTruthy();
  expect((batch!.body as { invoices: object[] }).invoices).toHaveLength(7);
});

test('what stands out comes first, and nothing is issued that was not read', async ({
  page,
  context,
}) => {
  await signIn(context, 'ACCOUNTANT');
  const full = plan(1);
  const api = await fakeBilling(context, {
    assignments: { [LAYLA]: [assign(LAYLA, full)], [OMAR]: [assign(OMAR, full)] },
    invoices: [
      draft(1),
      draft(2, { child: OMAR_REF, flags: ['unusual_amount'] }),
      draft(3, {
        child: { id: OMAR, name: { ar: 'يوسف علي', en: 'Youssef Ali' } },
        needs_discount_approval: true,
      }),
    ],
  });
  await page.goto(`/console/cycle?cycle=${CYCLE}`);
  const rows = page.getByRole('table', { name: 'مراجعة المسودات' }).getByRole('row');
  await expect(rows.nth(1)).toContainText('خصم ينتظر موافقة المالك');
  await expect(rows.nth(1).getByRole('checkbox')).toBeDisabled();
  await expect(rows.nth(2)).toContainText('مبلغ غير معتاد');
  await expect(rows.nth(2).getByRole('checkbox')).not.toBeChecked();
  await expect(rows.nth(3).getByRole('checkbox')).toBeChecked();
  await page.setViewportSize(PHONE);
  await expectAccessible(page);

  // Another person changes the draft while this page is open.
  api.state.invoices[0] = { ...api.state.invoices[0]!, version: 2 };
  await page.getByRole('button', { name: 'إصدار فاتورة واحدة' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'إصدار فاتورة واحدة' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'لم تصدر' })).toContainText(
    'تغيرت المسودة بعد فتح الصفحة',
  );
  expect(api.state.invoices[0]!.status).toBe('DRAFT');
});

test('a lost answer issues once', async ({ page, context }) => {
  await signIn(context, 'ACCOUNTANT');
  const api = await fakeBilling(context, { invoices: [draft(1), draft(2, { child: OMAR_REF })] });
  await page.goto(`/console/cycle?cycle=${CYCLE}`);
  const { answer } = api;
  let lost = 1;
  api.answer = (call) => {
    const answered = answer(call);
    return call.path === '/invoices/issue-batch' && lost-- > 0
      ? { status: 502, body: '' }
      : answered;
  };
  await page.getByRole('checkbox', { name: 'عمر حسن' }).uncheck();
  await page.getByRole('button', { name: 'إصدار فاتورة واحدة' }).click();
  const confirm = page.getByRole('alertdialog').getByRole('button', { name: 'إصدار فاتورة واحدة' });
  await confirm.click();
  await expect(page.getByRole('alertdialog').getByRole('alert')).toBeVisible();
  await confirm.click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  const sent = api.writes.filter(({ path }) => path === '/invoices/issue-batch');
  expect(new Set(sent.map(({ headers }) => headers['idempotency-key'])).size).toBe(1);
  expect(sent.length).toBeGreaterThan(1);
  expect(api.state.invoices.map(({ status }) => status)).toEqual(['ISSUED', 'DRAFT']);
});

test('a draft shows how each amount came about, and a manual discount waits for the owner', async ({
  page,
  context,
  browser,
}) => {
  await signIn(context, 'ACCOUNTANT');
  const invoices = [
    draft(1, {
      flags: ['prorated'],
      lines: [
        line(210_000, {
          snapshot: { ...SNAPSHOT, days: 21, of_days: 30, full_amount_minor: 300_000 },
        }),
        line(-21_000, {
          type: 'DISCOUNT',
          description: { ar: 'خصم الإخوة', en: 'Siblings' },
          snapshot: { ...SNAPSHOT, rate_bp: 1_000, base_minor: 210_000, sibling_rank: 2 },
        }),
      ],
    }),
  ];
  const api = await fakeBilling(context, { invoices });
  await page.goto(`/console/invoices/${invoiceId(1)}`);
  await expect(page.getByText('21 يومًا من 30', { exact: false })).toBeVisible();
  await expect(page.getByText('ترتيب الطفل بين إخوته في الحضانة: 2')).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'إضافة أو خصم مبلغ' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('النوع').selectOption('discount');
  await sheet.getByLabel('المبلغ').fill('٥٠٫٥');
  await sheet.getByLabel('ما تقرؤه الأسرة بالعربية').fill('خصم خاص');
  await sheet.getByLabel('ما تقرؤه الأسرة بالإنجليزية').fill('Special discount');
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet.getByLabel('السبب')).toBeFocused();
  await sheet.getByLabel('السبب').fill('ظروف الأسرة');
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet).toHaveCount(0);
  expect(api.writes.at(-1)!.body).toEqual({
    adjustments: [
      {
        description: { ar: 'خصم خاص', en: 'Special discount' },
        amount_minor: -5_050,
        reason: 'ظروف الأسرة',
      },
    ],
  });
  await expect(page.getByRole('button', { name: 'إصدار الفاتورة' })).toBeDisabled();

  // The owner finds it on the billing page.
  const other = await browser.newContext({ baseURL: new URL(page.url()).origin });
  await signIn(other, 'OWNER');
  const owners = await fakeBilling(other, { invoices: api.state.invoices });
  const owner = await other.newPage();
  await owner.goto('/console/billing');
  const waiting = owner.getByRole('region', { name: 'خصومات تنتظر موافقة المالك' });
  await waiting.getByRole('link', { name: 'مسودة' }).click();
  await expect(owner.getByText('ظروف الأسرة')).toBeVisible();
  await expect(owner.getByRole('button', { name: 'إصدار الفاتورة' })).toHaveCount(0);
  await owner.getByRole('button', { name: 'الموافقة على الخصم' }).click();
  await owner.getByRole('alertdialog').getByRole('button', { name: 'موافقة' }).click();
  await expect(owner.getByText('خصم ينتظر موافقة المالك')).toHaveCount(0);
  expect(owners.writes.at(-1)!.headers['if-match']).toBe('"2"');
  await other.close();
});

test('an issued invoice is corrected by a credit note that the owner approves', async ({
  page,
  context,
}) => {
  await signIn(context, 'ACCOUNTANT');
  const api = await fakeBilling(context, { invoices: [issued(1)] });
  await page.goto(`/console/invoices/${invoiceId(1)}`);
  await expect(page.getByRole('button', { name: 'إضافة أو خصم مبلغ' })).toHaveCount(0);
  await page.getByRole('button', { name: 'طلب إشعار دائن' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('المبلغ').fill('5,000');
  await sheet.getByLabel('السبب').fill('غياب طويل');
  await sheet.getByRole('button', { name: 'إرسال إلى المالك' }).click();
  await expect(sheet.getByLabel('المبلغ')).toHaveAttribute('aria-invalid', 'true');
  await sheet.getByLabel('المبلغ').fill('500');
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'إرسال إلى المالك' }).click();
  await expect(page.locator('main').getByText('بانتظار الموافقة')).toBeVisible();
  // It counts only when the owner agrees.
  expect(api.state.invoices[0]!.balance_minor).toBe(300_000);
});

test('the owner decides on credit notes', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  const one = issued(1);
  const two = issued(2, { child: OMAR_REF });
  const api = await fakeBilling(context, {
    invoices: [one, two],
    creditNotes: [
      creditNote(1, one, 50_000, 'غياب طويل'),
      creditNote(2, two, 30_000, 'خطأ في الحساب'),
    ],
  });
  await page.goto('/console/credit-notes');
  const card = (text: string) =>
    page.locator('main').getByRole('listitem').filter({ hasText: text });
  await expectAccessible(page);
  await card('غياب طويل').getByRole('button', { name: 'موافقة' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('INV-2027-000001');
  await page.getByRole('alertdialog').getByRole('button', { name: 'موافقة' }).click();
  await expect(card('غياب طويل')).toHaveCount(0);
  await card('خطأ في الحساب').getByRole('button', { name: 'رفض' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('السبب').fill('الحساب صحيح');
  await sheet.getByRole('button', { name: 'رفض' }).click();
  await expect(card('خطأ في الحساب')).toHaveCount(0);
  expect(api.writes.map(({ path }) => path.split('/').at(-1))).toEqual(['approve', 'reject']);
  await page.getByRole('tab', { name: 'المرفوضة' }).click();
  await expect(card('خطأ في الحساب')).toContainText('الحساب صحيح');
});

test('a plan is written, changed and archived', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  const api = await fakeBilling(context, { plans: [plan(1)] });
  await page.goto('/console/fee-plans');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'إضافة خطة' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('الاسم بالعربية').fill('نصف يوم');
  await sheet.getByLabel('الاسم بالإنجليزية').fill('Half day');
  const fee = sheet.getByRole('group', { name: 'البند 1' });
  await fee.getByLabel('نوع البند').selectOption('TUITION');
  await fee.getByLabel('ما تقرؤه الأسرة بالعربية').fill('المصروفات');
  await fee.getByLabel('ما تقرؤه الأسرة بالإنجليزية').fill('Tuition');
  await fee.getByLabel('المبلغ').fill('1.500');
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  // A thousand that was typed with a point is not guessed.
  await expect(fee.getByText('اكتب المبلغ بالأرقام', { exact: false })).toBeVisible();
  await fee.getByLabel('المبلغ').fill('1500');
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet).toHaveCount(0);
  expect(api.writes.at(-1)!.body).toMatchObject({
    name: { ar: 'نصف يوم', en: 'Half day' },
    components: [{ type: 'TUITION', amount_minor: 150_000, period: 'MONTHLY', discountable: true }],
  });

  // Children still have the first plan.
  const card = page.locator('main').getByRole('listitem').filter({ hasText: 'الخطة الكاملة' });
  await card
    .first()
    .getByRole('button', { name: /^أرشفة/ })
    .click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'أرشفة' }).click();
  await expect(page.getByRole('alertdialog').getByRole('alert')).toContainText('ما زال أطفال');
});

test('a sibling discount has its steps', async ({ page, context }) => {
  await signIn(context, 'ACCOUNTANT');
  const api = await fakeBilling(context);
  await page.goto('/console/fee-plans');
  await page.getByRole('tab', { name: 'الخصومات' }).click();
  await page.getByRole('button', { name: 'إضافة خصم' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('نوع الخصم').selectOption('SIBLING');
  await sheet.getByLabel('الاسم بالعربية').fill('خصم الإخوة');
  await sheet.getByLabel('الاسم بالإنجليزية').fill('Siblings');
  await sheet.getByLabel('النسبة').fill('10');
  await sheet.getByRole('button', { name: 'إضافة درجة' }).click();
  await sheet.getByLabel('النسبة').nth(1).fill('12.5');
  await sheet.getByLabel('الترتيب').fill('1');
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'حفظ' }).click();
  await expect(sheet).toHaveCount(0);
  expect(api.writes.at(-1)!.body).toMatchObject({
    type: 'SIBLING',
    position: 1,
    tiers: [
      { from_child: 2, rate_bp: 1_000 },
      { from_child: 3, rate_bp: 1_250 },
    ],
  });
});

test('reception sees the state of a child’s invoices, and no list of the nursery', async ({
  page,
  context,
}) => {
  await signIn(context, 'RECEPTIONIST');
  await fakeBilling(context, {
    invoices: [issued(1)],
    assignments: { [LAYLA]: [assign(LAYLA, plan(1, { components: null }))] },
    view: 'status',
  });
  await page.goto(`/console/children/${LAYLA}`);
  await page.getByRole('tab', { name: 'الرسوم' }).click();
  await expect(page.getByText('الخطة الكاملة')).toBeVisible();
  await expect(page.getByRole('table', { name: 'الفواتير' })).toContainText('INV-2027-000001');
  await expect(page.getByRole('button', { name: 'تعديل المدة' })).toHaveCount(0);
  await expectAccessible(page);
});

test('the billing pages read well in English on a phone', async ({ page, context }) => {
  await signIn(context, 'ACCOUNTANT');
  await context.addCookies([{ name: LOCALE_COOKIE, value: 'en', domain: 'localhost', path: '/' }]);
  await page.setViewportSize(PHONE);
  await fakeBilling(context, {
    invoices: [issued(1, { status: 'OVERDUE', overdue_days: 1 }), draft(2, { child: OMAR_REF })],
  });
  for (const [path, title] of [
    ['/console', 'Billing'],
    ['/console/invoices', 'Invoices'],
    [`/console/invoices/${invoiceId(1)}`, 'INV-2027-000001'],
    [`/console/cycle?cycle=${CYCLE}`, 'Invoices of the month'],
    ['/console/fee-plans', 'Fee plans'],
    ['/console/credit-notes', 'Credit notes'],
    ['/console/aging', ''],
  ] as const) {
    await page.goto(path);
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toContainText(title);
    await expect(page.locator('main').getByRole('status', { name: /loading/i })).toHaveCount(0);
    await expectAccessible(page);
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(wide, path).toBeLessThanOrEqual(0);
  }
});
