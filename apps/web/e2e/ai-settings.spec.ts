/** The screen of KF-S5-AI-007: what an owner decides about AI, and what it uses. */
import { expect, test, type BrowserContext } from '@playwright/test';
import type { components } from '@kf/contracts';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { fakeInbox } from './inbox-api';
import { expectAccessible, signIn } from './support';

type Settings = components['schemas']['AiSettings'];
type Usage = components['schemas']['AiUsage'];

async function fakeAi(
  context: BrowserContext,
  settings: Partial<Settings> = {},
  usage: Partial<Usage> = {},
) {
  const api = {
    patches: [] as unknown[],
    settings: {
      is_available: true,
      drafting_enabled: false,
      output_language: 'BOTH',
      version: 1,
      ...settings,
    } as Settings,
  };
  await fakeInbox(context);
  await context.route('**/api/v1/ai/settings', (route) => {
    const request = route.request();
    if (request.method() === 'PATCH') {
      expect(request.headers()['if-match']).toBe(`"${api.settings.version}"`);
      api.patches.push(request.postDataJSON());
      api.settings = {
        ...api.settings,
        ...(request.postDataJSON() as Partial<Settings>),
        version: api.settings.version + 1,
      };
    }
    return route.fulfill({ json: { data: api.settings } });
  });
  await context.route('**/api/v1/ai/usage', (route) =>
    route.fulfill({
      json: {
        data: {
          tokens_daily_limit: 200_000,
          tokens_used_today: 50_000,
          tokens_left_today: 150_000,
          resets_at: '2026-12-29T22:00:00Z',
          days: [
            {
              date: '2026-12-28',
              input_tokens: 40_000,
              output_tokens: 9_000,
              draft_count: 31,
              cost_usd_micros: 255_000,
            },
            {
              date: '2026-12-29',
              input_tokens: 41_000,
              output_tokens: 9_000,
              draft_count: 32,
              cost_usd_micros: 258_000,
            },
          ],
          ...usage,
        },
      },
    }),
  );
  return api;
}

test('an owner turns AI drafts on and chooses the language', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  const api = await fakeAi(context);
  await page.goto('/console/settings');
  const box = page.getByRole('checkbox', { name: /كتابة المسودات بالذكاء الاصطناعي/ });
  await expect(box).not.toBeChecked();
  // The owner knows what leaves the nursery before they turn it on.
  await expect(page.getByText('يُرسل الاسم الأول للطفل', { exact: false })).toBeVisible();
  await box.check();
  await page.getByRole('radio', { name: 'العربية فقط' }).check();
  await page.getByRole('button', { name: 'حفظ' }).click();
  await expect(page.getByText('تم الحفظ').first()).toBeVisible();
  expect(api.patches).toEqual([{ drafting_enabled: true, output_language: 'AR' }]);
  await expect(page.getByRole('meter')).toHaveAttribute('aria-valuenow', '50000');
  await expect(page.locator('main')).not.toContainText(/claude|prompt|model/i);
});

test('while the platform offers no AI it cannot be turned on', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  await fakeAi(context, { is_available: false }, { tokens_daily_limit: null, days: [] });
  await page.goto('/console/settings');
  await expect(page.getByText('غير متاح على المنصة الآن', { exact: false })).toBeVisible();
  await expect(page.getByRole('checkbox')).toBeDisabled();
  await expect(page.getByRole('meter')).toHaveCount(0);
});

test('nobody but the owner has the settings page', async ({ page, context }) => {
  await signIn(context, 'BRANCH_MANAGER');
  await fakeAi(context);
  const answer = await page.goto('/console/settings');
  expect(answer?.status()).toBe(404);
});

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: the AI settings are accessible`, async ({ page, context }) => {
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    await signIn(context, 'OWNER');
    await fakeAi(context);
    await page.goto('/console/settings');
    await expect(page.getByRole('table')).toBeVisible();
    await expectAccessible(page);
    if (process.env.KF_SHOTS) {
      await page.screenshot({ path: `${process.env.KF_SHOTS}/ai-settings-${locale}.png` });
    }
  });
}
