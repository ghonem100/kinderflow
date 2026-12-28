/** KF-S0-FE-005 acceptance: an example query and a mapped API error. */
import { expect, test } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { expectAccessible, signIn } from './support';

const READY = '**/api/v1/health/ready';
const TRACE_ID = '0198f2c4-7d1e-7abc-8def-0123456789ab';

test.beforeEach(({ context }) => signIn(context, 'SUPER_ADMIN'));

test('the readiness query renders each service', async ({ page }) => {
  await page.route(READY, (route) =>
    route.fulfill({
      json: { data: { status: 'degraded', checks: { database: true, redis: false } } },
    }),
  );
  await page.goto('/platform/health');
  const services = page.getByRole('list', { name: 'الخدمات' });
  await expect(services.getByRole('listitem').filter({ hasText: 'database' })).toContainText(
    'يعمل',
  );
  await expect(services.getByRole('listitem').filter({ hasText: 'redis' })).toContainText('متوقف');
  await expectAccessible(page);
});

for (const [locale, message, retry] of [
  ['ar', 'الخدمة غير متاحة الآن. حاول بعد قليل.', 'إعادة المحاولة'],
  ['en', 'The service is not available right now. Try again shortly.', 'Try again'],
] as const) {
  test(`${locale}: a problem response shows the mapped message and trace id`, async ({
    page,
    context,
  }) => {
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    let healthy = false;
    const languages = new Set<string | undefined>();
    await page.route(READY, async (route) => {
      languages.add(
        await route
          .request()
          .headerValue('accept-language')
          .then((v) => v ?? undefined),
      );
      if (healthy) {
        await route.fulfill({ json: { data: { status: 'ok', checks: { database: true } } } });
        return;
      }
      await route.fulfill({
        status: 503,
        contentType: 'application/problem+json',
        json: {
          type: 'https://docs.kinderflow.app/errors/SERVICE_UNAVAILABLE',
          title: 'Service unavailable',
          status: 503,
          code: 'SERVICE_UNAVAILABLE',
          trace_id: TRACE_ID,
        },
      });
    });
    await page.goto('/platform/health');
    const alert = page.getByRole('alert').filter({ hasText: message });
    // Two retries with backoff run before the failure is shown.
    await expect(alert).toBeVisible({ timeout: 10_000 });
    await expect(alert.getByTestId('trace-id')).toHaveText(TRACE_ID);
    expect([...languages]).toEqual([locale]);
    await expectAccessible(page);

    healthy = true;
    await alert.getByRole('button', { name: retry }).click();
    await expect(page.getByText('database')).toBeVisible();
  });
}
