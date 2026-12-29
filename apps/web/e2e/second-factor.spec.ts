/** The second factor of platform staff (RBAC §1.1, DISC-051), after sign-in and invitation. */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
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

const CODES = ['ABCD-EFGH-IJKL-MNOP', 'QRST-UVWX-YZ23-4567'];
const SECRET = 'ABCD'.repeat(8);
const URL_OF_APP = `otpauth://totp/KinderFlow:mona?secret=${SECRET}&issuer=KinderFlow`;

/** The API of an account that needs a code. Returns the codes it was given. */
async function fakeSecondFactor(
  context: BrowserContext,
  step: 'enroll' | 'verify',
  answer: (code: string) => ReturnType<typeof problem> | null = () => null,
) {
  const auth = await fakeAuth(context, ['SUPER_ADMIN']);
  const sent: string[] = [];
  const enrolled = { calls: 0 };
  for (const path of ['login', 'invitations/accept'])
    await context.route(`**/api/v1/auth/${path}`, (route) =>
      route.fulfill({
        json: { data: { mfa_token: 'challenge', mfa_step: step, expires_in: 600 } },
      }),
    );
  await context.route('**/api/v1/auth/mfa/enroll', (route) => {
    enrolled.calls += 1;
    return route.fulfill({ json: { data: { secret: SECRET, otpauth_url: URL_OF_APP } } });
  });
  await context.route('**/api/v1/auth/mfa/verify', (route) => {
    const body = route.request().postDataJSON() as { mfa_token: string; code: string };
    expect(body.mfa_token).toBe('challenge');
    sent.push(body.code);
    const refusal = answer(body.code);
    if (refusal) return route.fulfill(refusal);
    auth.alive = true;
    return route.fulfill({
      json: {
        data: {
          access_token: accessToken(auth.userId),
          token_type: 'Bearer',
          expires_in: 900,
          ...(step === 'enroll' ? { recovery_codes: CODES } : {}),
        },
      },
    });
  });
  return { sent, enrolled };
}

async function givePassword(page: Page): Promise<void> {
  await page.getByLabel('البريد الإلكتروني').fill(EMAIL);
  await page.getByLabel('كلمة المرور', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'دخول', exact: true }).click();
}
const giveCode = async (page: Page, code: string, label = 'رمز التحقق') => {
  await page.getByLabel(label).fill(code);
  await page.getByRole('button', { name: 'دخول', exact: true }).click();
};

test('the code comes after the password, in the digits of any keyboard', async ({
  page,
  context,
}) => {
  const { sent, enrolled } = await fakeSecondFactor(context, 'verify', (code) =>
    code === '000000' ? problem(401, 'AUTH_MFA_CODE_INVALID') : null,
  );
  await page.goto('/login');
  await givePassword(page);
  await expect(page.getByRole('heading', { name: 'الخطوة الثانية' })).toBeFocused();
  await expectAccessible(page);

  await giveCode(page, '123');
  await expect(page.getByText('اكتب الأرقام الستة كاملة.')).toBeVisible();
  await giveCode(page, '000000');
  await expect(page.getByRole('alert').filter({ hasText: 'استُخدم من قبل' })).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
  await giveCode(page, '١٢٣ ٤٥٦');
  await expect(page).toHaveURL('/platform');
  expect(sent).toEqual(['000000', '123456']);
  expect(enrolled.calls).toBe(0);
});

test('a recovery code signs in without the app', async ({ page, context }) => {
  const { sent } = await fakeSecondFactor(context, 'verify');
  await page.goto('/login');
  await givePassword(page);
  await page.getByRole('button', { name: 'التطبيق ليس معي الآن' }).click();
  await giveCode(page, 'ABCD', 'رمز الاسترداد');
  await expect(page.getByText('اكتب الرمز كاملًا')).toBeVisible();
  await expectAccessible(page);
  await giveCode(page, CODES[0]!, 'رمز الاسترداد');
  await expect(page).toHaveURL('/platform');
  expect(sent).toEqual(['ABCDEFGHIJKLMNOP']);
});

test('a challenge that ran out goes back to the password and says why', async ({
  page,
  context,
}) => {
  await fakeSecondFactor(context, 'verify', () => problem(401, 'AUTH_TOKEN_EXPIRED'));
  await page.goto('/login');
  await givePassword(page);
  await giveCode(page, '123456');
  await expect(page.getByRole('alert').filter({ hasText: 'انتهت الجلسة' })).toBeVisible();
  await expect(page.getByLabel('البريد الإلكتروني')).toBeVisible();
});

for (const [locale, start] of [
  ['ar', '/login'],
  ['en', '/accept-invite#token=abc.def'],
] as const)
  test(`${locale}: ${start} sets the app up and shows the recovery codes once`, async ({
    page,
    context,
  }) => {
    const { enrolled } = await fakeSecondFactor(context, 'enroll');
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    const arabic = locale === 'ar';
    await page.goto(start);
    if (arabic) await givePassword(page);
    else {
      await page.getByLabel('New password').fill(PASSWORD);
      await page.getByRole('button', { name: 'Activate account' }).click();
    }
    const code = page.getByRole('img', { name: /QR/ });
    await expect(code).toBeVisible();
    await expect(page.getByText('ABCD ABCD ABCD ABCD ABCD ABCD ABCD ABCD')).toBeVisible();
    await expect(page.getByRole('link', { name: /على هذا الجهاز|on this device/ })).toHaveAttribute(
      'href',
      URL_OF_APP,
    );
    await expectAccessible(page);
    await page.screenshot({ path: test.info().outputPath('setup.png'), fullPage: true });

    await page.getByLabel(/^(رمز التحقق|Verification code)$/).fill('123456');
    await page.getByRole('button', { name: /^(دخول|Sign in)$/ }).click();
    for (const each of CODES) await expect(page.getByText(each)).toBeVisible();
    await expect(page.getByRole('heading', { level: 2 })).toBeFocused();
    await expectAccessible(page);
    await page.screenshot({ path: test.info().outputPath('codes.png'), fullPage: true });
    await page.getByRole('button', { name: /متابعة|continue/ }).click();
    await expect(page).toHaveURL('/platform');
    expect(enrolled.calls).toBe(1);
  });

test('a session that ended under an open page asks for the code too', async ({ page, context }) => {
  const auth = await signIn(context, 'SUPER_ADMIN');
  await page.goto('/platform');
  await expect.poll(() => auth.calls.me).toBe(1);
  auth.alive = false;
  await fakeSecondFactorOver(page, context);
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('كلمة المرور', { exact: true }).fill(PASSWORD);
  await dialog.getByRole('button', { name: 'دخول', exact: true }).click();
  await dialog.getByLabel('رمز التحقق').fill('123456');
  await dialog.getByRole('button', { name: 'دخول', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

/** The session is gone, and the next call finds out. */
async function fakeSecondFactorOver(page: Page, context: BrowserContext): Promise<void> {
  await fakeSecondFactor(context, 'verify');
  let expired = true;
  await context.route('**/api/v1/auth/me', (route) => {
    if (!expired) return route.fallback();
    expired = false;
    return route.fulfill(problem(401, 'AUTH_TOKEN_EXPIRED'));
  });
  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 5 * 60_000;
    window.dispatchEvent(new Event('visibilitychange'));
  });
}
