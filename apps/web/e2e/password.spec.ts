/** The pages behind the emailed links of KF-S1-AUTH-008 and KF-S1-AUTH-009. */
import { expect, test, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import {
  EMAIL,
  PASSWORD,
  accessToken,
  expectAccessible,
  fakeAuth,
  problem,
  signIn,
} from './support';

const FORGOT = '**/api/v1/auth/password/forgot';
const RESET = '**/api/v1/auth/password/reset';
const ACCEPT = '**/api/v1/auth/invitations/accept';

const setPassword = async (page: Page, button: string, password = PASSWORD) => {
  await page.getByLabel('كلمة المرور الجديدة').fill(password);
  await page.getByRole('button', { name: button }).click();
};

test('asking for a link gives one answer and names no account', async ({ page }) => {
  let sent: unknown;
  await page.route(FORGOT, (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ status: 202 });
  });
  await page.goto('/login');
  await page.getByRole('link', { name: 'نسيت كلمة المرور؟' }).click();
  await page.getByRole('button', { name: 'إرسال الرابط' }).click();
  await expect(page.getByText('اكتب بريدًا إلكترونيًا صحيحًا.')).toBeVisible();
  await page.getByLabel('البريد الإلكتروني').fill(EMAIL);
  await page.getByRole('button', { name: 'إرسال الرابط' }).click();
  await expect(page.getByRole('status')).toContainText('إذا كان لهذا البريد حساب');
  expect(sent).toEqual({ email: EMAIL });
});

test('a new password is saved with the token of the link', async ({ page }) => {
  const sent: unknown[] = [];
  const pages: string[] = [];
  page.on('request', (request) => pages.push(request.url()));
  await page.route(RESET, (route) => {
    const body = route.request().postDataJSON() as { password: string };
    sent.push(body);
    return body.password === 'password123'
      ? route.fulfill({
          status: 422,
          contentType: 'application/problem+json',
          json: {
            ...problem(422, 'VALIDATION_FAILED').json,
            errors: [{ pointer: '/password', code: 'PASSWORD_BREACHED', message: 'breached' }],
          },
        })
      : route.fulfill({ status: 204 });
  });
  await page.goto('/reset-password#token=abc.def');
  await setPassword(page, 'حفظ كلمة المرور', 'short');
  await expect(page.getByText('كلمة المرور أقصر من 10 أحرف.')).toBeVisible();
  expect(sent).toHaveLength(0);

  await setPassword(page, 'حفظ كلمة المرور', 'password123');
  await expect(page.getByText('شائعة أو مسرّبة')).toBeVisible();
  await expect(page.getByLabel('كلمة المرور الجديدة')).toBeFocused();

  await setPassword(page, 'حفظ كلمة المرور');
  await expect(page.getByRole('status')).toContainText('تم تغيير كلمة المرور');
  expect(sent.at(-1)).toEqual({ token: 'abc.def', password: PASSWORD });
  expect(pages.filter((url) => url.includes('abc.def'))).toEqual([]);
});

test('a used or missing reset link offers a new one', async ({ page }) => {
  await page.route(RESET, (route) => route.fulfill(problem(401, 'AUTH_RESET_TOKEN_INVALID')));
  await page.goto('/reset-password#token=used');
  await setPassword(page, 'حفظ كلمة المرور');
  await expect(page.getByRole('alert').filter({ hasText: 'غير صالح' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'طلب رابط جديد' })).toBeVisible();

  await page.goto('/login');
  await page.goto('/reset-password');
  await page.getByRole('link', { name: 'طلب رابط جديد' }).click();
  await expect(page).toHaveURL('/forgot-password');
});

test('accepting an invitation signs in and opens the right surface', async ({ page, context }) => {
  const auth = await fakeAuth(context, ['TEACHER']);
  let sent: unknown;
  await context.route(ACCEPT, (route) => {
    sent = route.request().postDataJSON();
    auth.alive = true;
    return route.fulfill({
      json: { data: { access_token: accessToken(), token_type: 'Bearer', expires_in: 900 } },
    });
  });
  await page.goto('/accept-invite#token=abc.def');
  await page.getByLabel('الاسم كما يظهر للآخرين').fill('منى سالم');
  await setPassword(page, 'تفعيل الحساب');
  await expect(page).toHaveURL('/teacher');
  expect(sent).toEqual({ token: 'abc.def', password: PASSWORD, display_name: 'منى سالم' });
});

test('an expired invitation says who to ask', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  await context.route(ACCEPT, (route) => route.fulfill(problem(401, 'AUTH_INVITE_EXPIRED')));
  await page.goto('/accept-invite#token=old');
  await setPassword(page, 'تفعيل الحساب');
  await expect(page.getByRole('alert').filter({ hasText: 'انتهت مدة الدعوة' })).toBeVisible();
});

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: the link pages are accessible on a phone`, async ({ page, context }) => {
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 360, height: 740 });
    for (const path of ['/forgot-password', '/reset-password#token=a', '/accept-invite#token=a']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expectAccessible(page);
    }
  });
}
