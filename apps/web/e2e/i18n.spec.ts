/** KF-S0-FE-004 acceptance: the right-to-left proof page. */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { expectAccessible, signIn } from './support';

const open = async (page: Page, locale: 'ar' | 'en') => {
  await page
    .context()
    .addCookies([{ name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' }]);
  await page.goto('/stub-i18n');
  await page.evaluate(() => document.fonts.ready);
};

/** The horizontal center of each word, as painted. */
const centers = (paragraph: Locator, words: readonly string[]) =>
  paragraph.evaluate((node, targets) => {
    const text = node.firstChild as Text;
    return targets.map((word) => {
      const range = document.createRange();
      const start = text.data.indexOf(word);
      range.setStart(text, start);
      range.setEnd(text, start + word.length);
      const { left, width } = range.getBoundingClientRect();
      return left + width / 2;
    });
  }, words);

const isDescending = (values: number[]) =>
  values.every((value, index) => index === 0 || value < (values[index - 1] ?? 0));

test('Arabic is the default even for an English browser', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-US' });
  const page = await context.newPage();
  await page.goto('/stub-i18n');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await context.close();
});

test('switching the language flips direction, font and formatting in place', async ({ page }) => {
  await open(page, 'ar');
  const html = page.locator('html');
  const body = page.locator('body');
  await expect(html).toHaveAttribute('dir', 'rtl');
  await expect(body).toHaveCSS('font-family', /^"IBM Plex Sans Arabic"/);
  await expect(page.getByTestId('moment')).toContainText('18 يوليو 2026، 07:42');
  await expect(page.locator('td').first()).toHaveText(/1,500.*ج\.م/);

  await page.getByRole('button', { name: 'English' }).click();
  await expect(html).toHaveAttribute('dir', 'ltr');
  await expect(html).toHaveAttribute('lang', 'en');
  await expect(body).toHaveCSS('font-family', /^"IBM Plex Sans"/);
  await expect(page.getByTestId('moment')).toContainText('18 July 2026, 07:42');
  await expect(page.locator('td').first()).toHaveText(/1,500\sEGP/);

  await page.reload();
  await expect(html).toHaveAttribute('lang', 'en');
});

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: an Arabic sentence with a Latin name keeps its order`, async ({ page }) => {
    await open(page, locale);
    const arabic = page.getByTestId('ar-with-latin');
    // Read right to left, so each word sits left of the one before it.
    expect(isDescending(await centers(arabic, ['لعب', 'iPad', 'لمدة', '20', 'دقيقة']))).toBe(true);
    const english = page.getByTestId('en-with-arabic');
    expect(isDescending((await centers(english, ['Omar', 'مريم', 'lunch'])).reverse())).toBe(true);
    await expect(page.getByTestId('notes')).toHaveScreenshot(`mixed-text-${locale}.png`);
  });

  test(`${locale}: money uses tabular figures and lines up at the inline end`, async ({ page }) => {
    await open(page, locale);
    const amounts = page.locator('td bdi');
    await expect(amounts.first()).toHaveCSS('font-variant-numeric', 'tabular-nums');
    const edges = await amounts.evaluateAll(
      (nodes, side) => nodes.map((node) => Math.round(node.getBoundingClientRect()[side])),
      locale === 'ar' ? ('left' as const) : ('right' as const),
    );
    expect(new Set(edges).size).toBe(1);
  });

  test(`${locale}: nothing overflows on a phone, and axe passes`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await open(page, locale);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    await expectAccessible(page);
  });
}

test('fonts come from this origin only', async ({ page }) => {
  const origins = new Set<string>();
  page.on('request', (request) => origins.add(new URL(request.url()).origin));
  await open(page, 'ar');
  expect([...origins]).toEqual(['http://localhost:3101']);
});

test('a surface shell follows the language', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  await page.goto('/console');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Audit log' })).toBeVisible();
  const box = await page.locator('aside').boundingBox();
  expect(box?.x).toBe(0);
  await expectAccessible(page);
});
