/** KF-S0-FE-003 acceptance: components in both languages and both themes. */
import { expect, test } from '@playwright/test';
import { expectAccessible } from './support';

test.beforeEach(({ page }) => page.goto('/stub-ui'));

test('every component passes axe in ar and en, light and dark', async ({ page }) => {
  await expect(page.getByTestId(/^(light|dark)-(ar|en)$/)).toHaveCount(4);
  await expectAccessible(page);
});

test('loading keeps the width of every button and sets aria-busy', async ({ page }) => {
  const panel = page.getByTestId('light-ar');
  const buttons = panel.getByRole('button', { name: 'حفظ التغييرات' });
  await expect(buttons).toHaveCount(6);
  const widths = () =>
    buttons.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().width));
  const before = await widths();
  await panel.getByRole('button', { name: 'loading' }).click();
  await expect(buttons.first()).toHaveAttribute('aria-busy', 'true');
  expect(await widths()).toEqual(before);
});

test('the layout mirrors: an affix sits at the inline end', async ({ page }) => {
  for (const [id, text, side] of [
    ['light-ar', 'ج.م', 'before'],
    ['light-en', 'EGP', 'after'],
  ] as const) {
    const panel = page.getByTestId(id);
    const affix = await panel.getByText(text, { exact: true }).boundingBox();
    const field = await panel.getByRole('textbox').first().boundingBox();
    if (!affix || !field) throw new Error('not rendered');
    expect(affix.x < field.x ? 'before' : 'after').toBe(side);
  }
});

test('dark panels use the dark palette', async ({ page }) => {
  const color = (id: string) =>
    page.getByTestId(id).evaluate((node) => getComputedStyle(node).backgroundColor);
  expect(await color('dark-en')).not.toBe(await color('light-en'));
});

test('a toast appears at the bottom, announced politely', async ({ page }) => {
  await page.getByTestId('light-ar').getByRole('button', { name: 'toast' }).click();
  const toast = page.getByRole('listitem').filter({ hasText: 'تم الحفظ' });
  await expect(toast).toBeVisible();
  await expect(page.locator('section[aria-live=polite]')).toHaveCount(1);
  await expectAccessible(page);
});
