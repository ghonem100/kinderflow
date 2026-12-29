/** KF-S6-FE-003 and KF-S6-FE-004: recording a payment, its receipt, and the parent's page. */
import { expect, test, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import {
  OMAR,
  draft,
  fakeBilling,
  invoiceId,
  issued,
  line,
  payment,
  paymentId,
  type Seed,
} from './billing-api';
import { MONA } from './children-api';
import { expectAccessible, signIn } from './support';

const OMAR_REF = { id: OMAR, name: { ar: 'عمر حسن', en: 'Omar Hassan' } };
/** An amount as the page writes it, with its digits kept left to right. */
const egp = (digits: string) => `\u2066${digits}\u2069 ج.م`;
const PHONE = { width: 390, height: 844 };
/** The second falls due first, so the order on the screen is not the order of the numbers. */
const open = (): Pick<Seed, 'invoices'> => ({
  invoices: [
    issued(1, { child: OMAR_REF, due_date: '2027-01-10' }),
    issued(2, {
      lines: [line(200_000)],
      cycle: '2026-12',
      due_date: '2026-12-10',
      status: 'OVERDUE',
      overdue_days: 30,
    }),
  ],
});
const pickMona = async (page: Page) => {
  await page.goto('/console/record-payment');
  await page.getByLabel('البحث عن ولي أمر مسجل').fill('منى');
  await page.getByRole('button', { name: /منى سالم/ }).click();
  await expect(page.getByRole('heading', { name: 'منى سالم' })).toBeFocused();
};
const invoiceRow = (page: Page, number: string) =>
  page.getByRole('group', { name: 'توزيع المبلغ على الفواتير' }).getByRole('listitem').filter({
    hasText: number,
  });

test('the oldest invoice is paid first, and the receipt is read before it is recorded', async ({
  page,
  context,
}) => {
  await signIn(context, 'ACCOUNTANT');
  const api = await fakeBilling(context, open());
  await pickMona(page);
  await page.getByLabel('المبلغ').fill('٢٥٠٠');
  await expect(invoiceRow(page, 'INV-2027-000002')).toContainText(egp('2,000'));
  await expect(invoiceRow(page, 'INV-2027-000001')).toContainText(`المخصص لها${egp('500')}`);
  await page.getByLabel('طريقة الدفع').selectOption('BANK_TRANSFER');
  await page.getByLabel('المرجع').fill('TRX-77');
  await expectAccessible(page);

  await page.getByRole('button', { name: 'مراجعة الإيصال' }).click();
  const receipt = page.getByRole('dialog', { name: 'الإيصال قبل التسجيل' });
  await expect(receipt).toContainText('تحويل بنكي');
  await expect(receipt.getByRole('listitem')).toHaveCount(2);
  await expectAccessible(page);
  expect(api.writes).toEqual([]);
  await receipt.getByRole('button', { name: 'تسجيل الدفعة' }).click();

  await expect(page).toHaveURL(`/console/payments/${paymentId(1)}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('REC-2027-000001');
  await expectAccessible(page);
  expect(api.writes[0]).toMatchObject({
    path: '/payments',
    body: {
      guardian_id: MONA,
      amount_minor: 250_000,
      currency: 'EGP',
      method: 'BANK_TRANSFER',
      reference: 'TRX-77',
      allocations: [
        { invoice_id: invoiceId(2), amount_minor: 200_000 },
        { invoice_id: invoiceId(1), amount_minor: 50_000 },
      ],
    },
  });
  expect(api.state.invoices.map(({ status }) => status)).toEqual(['PARTIALLY_PAID', 'PAID']);
});

test('the split can be changed, within what is open and what was paid', async ({
  page,
  context,
}) => {
  await signIn(context, 'ACCOUNTANT');
  const api = await fakeBilling(context, open());
  await pickMona(page);
  await page.getByLabel('المبلغ').fill('1000');
  await page.getByRole('button', { name: 'تعديل التوزيع' }).click();
  const first = page.getByLabel('المخصص للفاتورة INV-2027-000002');
  const second = page.getByLabel('المخصص للفاتورة INV-2027-000001');
  await expect(first).toHaveValue('1000');
  await second.fill('300');
  await expect(page.getByText('مجموع التوزيع أكبر من المبلغ المدفوع.')).toBeVisible();
  await page.getByRole('button', { name: 'مراجعة الإيصال' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await second.fill('3500');
  await expect(second).toHaveAttribute('aria-invalid', 'true');
  await first.fill('');
  await second.fill('1000');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'مراجعة الإيصال' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'تسجيل الدفعة' }).click();
  await expect(page).toHaveURL(/payments/);
  expect((api.writes[0]!.body as { allocations: object[] }).allocations).toEqual([
    { invoice_id: invoiceId(1), amount_minor: 100_000 },
  ]);
});

test('paying too much is explained first, and the credit pays the next invoice', async ({
  page,
  context,
}) => {
  await signIn(context, 'ACCOUNTANT');
  const api = await fakeBilling(context, { invoices: [issued(1)] });
  await pickMona(page);
  await page.getByLabel('المبلغ').fill('3500');
  await expect(page.getByText(`المبلغ يزيد على المستحق: ${egp('500')}`)).toBeVisible();
  await page.getByRole('button', { name: 'مراجعة الإيصال' }).click();
  const receipt = page.getByRole('dialog');
  await expect(receipt).toContainText('تُحفظ الزيادة رصيدًا باسم منى سالم');
  await receipt.getByRole('button', { name: 'تسجيل الدفعة' }).click();
  await expect(page.getByText('رصيد متبقٍ لولي الأمر')).toBeVisible();

  api.state.invoices.push(issued(2, { cycle: '2027-02', due_date: '2027-02-10' }));
  await pickMona(page);
  await page.getByRole('button', { name: 'استخدام الرصيد' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'استخدام الرصيد' }).click();
  await expect(page.getByRole('button', { name: 'استخدام الرصيد' })).toHaveCount(0);
  expect(api.state.invoices[1]).toMatchObject({ status: 'PARTIALLY_PAID', paid_minor: 50_000 });
});

test('a payment whose answer was lost is recorded once', async ({ page, context }) => {
  await signIn(context, 'ACCOUNTANT');
  const api = await fakeBilling(context, open());
  const { answer } = api;
  let lost = true;
  api.answer = (call) => {
    const answered = answer(call);
    if (call.path !== '/payments' || call.method !== 'POST' || !lost) return answered;
    lost = false;
    return { status: 502, body: '' };
  };
  await pickMona(page);
  await page.getByLabel('المبلغ').fill('100');
  const preview = page.getByRole('button', { name: 'مراجعة الإيصال' });
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'تسجيل الدفعة' });
  await preview.click();
  await confirm.click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  // Closing the preview and opening it again is still the same payment.
  await page.getByRole('button', { name: 'رجوع للتعديل' }).click();
  await preview.click();
  await confirm.click();
  await expect(page).toHaveURL(`/console/payments/${paymentId(1)}`);
  expect(api.state.payments).toHaveLength(1);
});

test('reception takes cash only, and cannot reverse', async ({ page, context }) => {
  await signIn(context, 'RECEPTIONIST');
  const api = await fakeBilling(context, open());
  await pickMona(page);
  await expect(page.getByText('نقدي. يسجل المحاسب طرق الدفع الأخرى.')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'طريقة الدفع' })).toHaveCount(0);
  await page.getByLabel('المبلغ').fill('100');
  await page.getByLabel('تاريخ الاستلام').fill('2099-01-01T10:00');
  await page.getByRole('button', { name: 'مراجعة الإيصال' }).click();
  await expect(page.getByText('أدخل وقتًا ليس في المستقبل.')).toBeVisible();
  await page.getByLabel('تاريخ الاستلام').fill('2026-12-01T10:00');
  await page.getByRole('button', { name: 'مراجعة الإيصال' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'تسجيل الدفعة' }).click();
  await expect(page.getByRole('button', { name: 'تنزيل أو طباعة' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'إلغاء الدفعة' })).toHaveCount(0);
  expect(api.writes[0]!.body).toMatchObject({
    method: 'CASH',
    received_at: '2026-12-01T08:00:00.000Z',
  });
});

test('the accountant reverses a payment, and its invoice is open again', async ({
  page,
  context,
}) => {
  await signIn(context, 'ACCOUNTANT');
  const [row] = open().invoices!;
  const paid = payment(1, { id: MONA, name: 'منى سالم' }, 300_000, {
    allocations: [
      {
        invoice_id: row!.id,
        invoice_number: row!.number!,
        child: row!.child,
        cycle: row!.cycle,
        amount_minor: 300_000,
      },
    ],
  });
  const { id: payment_id, number, received_at } = paid;
  const api = await fakeBilling(context, {
    payments: [paid],
    invoices: [
      {
        ...row!,
        status: 'PAID',
        paid_minor: 300_000,
        balance_minor: 0,
        payments: [{ payment_id, number, received_at, amount_minor: 300_000 }],
      },
    ],
  });
  await page.goto('/console/payments');
  await expectAccessible(page);
  await page.getByRole('link', { name: 'REC-2027-000001' }).click();
  await page.getByRole('button', { name: 'إلغاء الدفعة' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('السبب').fill('سُجلت مرتين');
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'إلغاء الدفعة' }).click();
  await expect(page.getByText('أُلغي بالإيصال')).toBeVisible();
  await expect(page.getByRole('button', { name: 'إلغاء الدفعة' })).toHaveCount(0);
  expect(api.state.invoices[0]!.status).toBe('ISSUED');
  await page.goto('/console/payments');
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(3);
});

test('a parent sees what is owed, each invoice, the receipts and how to pay', async ({
  page,
  context,
}) => {
  await signIn(context, 'PARENT');
  await page.setViewportSize(PHONE);
  const covered = payment(1, { id: MONA, name: 'منى سالم' }, 100_000, {
    unallocated_minor: 20_000,
  });
  const api = await fakeBilling(context, {
    ...open(),
    payments: [covered],
    view: 'family',
    instructions: { ar: 'حساب البنك 1234', en: 'Bank account 1234' },
  });
  // A draft is not the family's business yet.
  api.state.invoices.push(draft(9));
  await page.goto('/parent/payments');
  const main = page.locator('main');
  await expect(main.getByText(egp('4,800'))).toBeVisible();
  await expect(main.getByText(`منها ${egp('2,000')} تجاوزت موعد السداد.`)).toBeVisible();
  await expect(main.getByText('حساب البنك 1234')).toBeVisible();
  const invoices = page.getByRole('region', { name: 'الفواتير' });
  await expect(invoices.getByRole('listitem')).toHaveCount(2);
  await expectAccessible(page);

  await invoices.getByRole('link', { name: /ليلى أحمد/ }).click();
  await expect(page.getByText('المصروفات الشهرية')).toBeVisible();
  await expect(page.getByRole('button')).not.toContainText(['طلب إشعار دائن']);
  await expectAccessible(page);

  // Coming back asks again: somebody paid at the desk in the meantime.
  const asked = () => api.calls.filter(({ path }) => path === '/me/balance').length;
  const before = asked();
  api.state.invoices = api.state.invoices.filter(({ number }) => number !== 'INV-2027-000002');
  await page.getByRole('link', { name: 'المدفوعات' }).first().click();
  await expect(main.getByText(egp('2,800'))).toBeVisible();
  expect(asked()).toBeGreaterThan(before);

  await page.getByRole('link', { name: 'REC-2027-000001' }).click();
  await expect(page.getByRole('button', { name: 'تنزيل أو طباعة' })).toBeVisible();
  await expect(page.getByText('سجّلها')).toHaveCount(0);
  await expectAccessible(page);
  // Only the receipt goes on paper.
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'تنزيل أو طباعة' })).toBeHidden();
});

test('a parent who owes nothing reads that, in English', async ({ page, context }) => {
  await signIn(context, 'PARENT');
  await context.addCookies([{ name: LOCALE_COOKIE, value: 'en', domain: 'localhost', path: '/' }]);
  await page.setViewportSize(PHONE);
  await fakeBilling(context, { view: 'family' });
  await page.goto('/parent/payments');
  await expect(page.getByText('No invoice is open.')).toBeVisible();
  await expect(page.getByText('No invoices yet.')).toBeVisible();
  await expectAccessible(page);
});

test('the owner sets due days, reminders, a late fee and how to pay', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  const api = await fakeBilling(context);
  const { answer } = api;
  let settings: Record<string, unknown> = {
    locale: 'ar-EG',
    version: 4,
    billing: {
      currency: 'EGP',
      due_days: 7,
      reminder_days: [3, 7, 14],
      late_fee: null,
      payment_instructions: null,
    },
  };
  api.answer = (call) => {
    if (call.path !== '/settings') return answer(call);
    if (call.method === 'PATCH') settings = { ...settings, ...(call.body as object), version: 5 };
    return { json: { data: settings } };
  };
  await page.goto('/console/settings');
  const save = page.getByRole('button', { name: 'حفظ' }).first();
  await page.getByLabel('أيام التذكير').fill('5، 5');
  await save.click();
  await expect(page.getByText('اكتب أيامًا من 1 إلى 180', { exact: false })).toBeVisible();
  await page.getByLabel('أيام التذكير').fill('٥، 10');
  await page.getByRole('checkbox', { name: /غرامة تأخير/ }).check();
  await page.getByLabel('المبلغ').fill('50');
  await page.getByLabel('طريقة السداد بالعربية').fill('حساب البنك');
  await save.click();
  await expect(page.getByText('اكتب طريقة السداد باللغتين', { exact: false })).toBeVisible();
  await page.getByLabel('طريقة السداد بالإنجليزية').fill('Bank account');
  await expectAccessible(page);
  await save.click();
  await expect.poll(() => api.writes.length).toBe(1);
  expect(api.writes[0]!.headers['if-match']).toBe('"4"');
  expect(api.writes[0]!.body).toEqual({
    billing: {
      due_days: 7,
      reminder_days: [5, 10],
      late_fee: { type: 'FLAT', amount_minor: 5_000, rate_bp: null, grace_days: 0 },
      payment_instructions: { ar: 'حساب البنك', en: 'Bank account' },
    },
  });
});
