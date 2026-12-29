/**
 * KF-S6-QA-003: a month of invoices for a hundred children, from the preview to the
 * parent's receipt, in both languages.
 *
 * The test measures what the app takes. What a person takes is an allowance: a glance
 * at each draft, a look inside each one that stands out, and the preview and the
 * confirmation. Timing a real accountant is still owed (KF-S6-QA-004).
 */
import { expect, test } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { CYCLE, fakeBilling, nursery } from './billing-api';
import { signIn } from './support';

const CHILDREN = 100;
const FLAGGED = 10;
const PERSON_MS = { glance: 3_000, look: 15_000, decide: 60_000 };
const LIMIT_MS = 10 * 60_000;

const TEXT = {
  ar: {
    make: /^إعداد 100/,
    review: 'مراجعة المسودات',
    child: 'طفل 007',
    payer: 'ولي أمر 007',
    issue: /^إصدار 100/,
    all: 'صدرت كل فواتير هذا الشهر.',
    find: 'البحث عن ولي أمر مسجل',
    amount: 'المبلغ',
    preview: 'مراجعة الإيصال',
    record: 'تسجيل الدفعة',
    download: 'تنزيل أو طباعة',
    invoices: 'الفواتير',
    receipts: 'الإيصالات',
    paid: 'مدفوعة',
  },
  en: {
    make: /^Make 100/,
    review: 'Check the drafts',
    child: 'Child 007',
    payer: 'ولي أمر 007',
    issue: /^Issue 100/,
    all: 'Every invoice of this month is issued.',
    find: 'Find a registered guardian',
    amount: 'Amount',
    preview: 'Check the receipt',
    record: 'Record the payment',
    download: 'Download or print',
    invoices: 'Invoices',
    receipts: 'Receipts',
    paid: 'Paid',
  },
} as const;

for (const locale of ['ar', 'en'] as const) {
  test(`a hundred invoices take less than ten minutes, ${locale}`, async ({
    page,
    context,
    browser,
  }, testInfo) => {
    test.setTimeout(60_000);
    const t = TEXT[locale];
    const cookie = { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' };
    await context.addCookies([cookie]);
    await signIn(context, 'ACCOUNTANT');
    const seed = nursery(CHILDREN);
    const api = await fakeBilling(context, { ...seed, runStep: 40, flagEvery: CHILDREN / FLAGGED });

    // Generate, review, issue.
    const start = performance.now();
    await page.goto(`/console/cycle?cycle=${CYCLE}`);
    await page.getByRole('button', { name: t.make }).click();
    const drafts = page.getByRole('table', { name: t.review });
    await expect(drafts.getByRole('row')).toHaveCount(CHILDREN + 1);
    const boxes = drafts.getByRole('checkbox');
    for (let n = 0; n < FLAGGED; n += 1) {
      await expect(boxes.nth(n)).not.toBeChecked();
      await boxes.nth(n).check();
    }
    await page.getByRole('button', { name: t.issue }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: t.issue }).click();
    await expect(page.getByText(t.all)).toBeVisible();
    const app = Math.round(performance.now() - start);
    const person = CHILDREN * PERSON_MS.glance + FLAGGED * PERSON_MS.look + PERSON_MS.decide;
    const text = `${locale}: app ${app} ms; with a person ${Math.round((app + person) / 1_000)} s of ${LIMIT_MS / 1_000}`;
    testInfo.annotations.push({ type: 'timing', description: text });
    console.log(text);
    expect(app + person).toBeLessThan(LIMIT_MS);
    expect(api.state.invoices.every(({ status }) => status === 'ISSUED')).toBe(true);

    // One family pays at the desk.
    await page.goto('/console/record-payment');
    await page.getByLabel(t.find).fill(t.payer);
    await page.getByRole('button', { name: t.payer }).click();
    await page.getByLabel(t.amount).fill('3500');
    await page.getByRole('button', { name: t.preview }).click();
    await page.getByRole('dialog').getByRole('button', { name: t.record }).click();
    await expect(page.getByRole('button', { name: t.download })).toBeVisible();

    // That parent sees the invoice and the receipt.
    const home = await browser.newContext({ baseURL: new URL(page.url()).origin });
    await home.addCookies([cookie]);
    await signIn(home, 'PARENT');
    const family = seed.families.filter(({ guardian }) => guardian.full_name === t.payer);
    const mine = family[0]!.children[0];
    await fakeBilling(home, {
      ...seed,
      families: family,
      invoices: api.state.invoices.filter((row) => row.child.id === mine),
      payments: api.state.payments,
      view: 'family',
    });
    const parent = await home.newPage();
    await parent.goto('/parent/payments');
    const invoice = parent.getByRole('region', { name: t.invoices }).getByRole('listitem');
    await expect(invoice).toHaveCount(1);
    await expect(invoice).toContainText(t.child);
    await expect(invoice).toContainText(t.paid);
    await parent.getByRole('region', { name: t.receipts }).getByRole('link').click();
    await expect(parent.getByRole('button', { name: t.download })).toBeVisible();
    await expect(parent.locator('main')).toContainText(t.child);
    await home.close();
  });
}
