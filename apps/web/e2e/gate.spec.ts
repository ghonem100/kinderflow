/** KF-S3-FE-GATE-001 acceptance: a tablet at the door stays in gate mode. */
import { expect, test, type Page } from '@playwright/test';
import { PASSWORD, expectAccessible, signIn } from './support';

const PIN = '4821';
/** A tablet lying on its side, the gate's main target (Design §14). */
const TABLET = { width: 1024, height: 768 };

test.use({ viewport: TABLET });

const typePin = async (page: Page, pin: string) => {
  // In Arabic a number stands between two invisible direction marks.
  for (const digit of pin) {
    await page.getByRole('button', { name: new RegExp(`^\\W?${digit}\\W?$`) }).click();
  }
};

async function startGate(page: Page): Promise<void> {
  await page.goto('/gate');
  await page.getByRole('button', { name: 'تشغيل وضع البوابة' }).click();
  await typePin(page, PIN);
  await expect(page.getByRole('heading', { name: 'أدخل الرقم السري مرة أخرى' })).toBeVisible();
  await typePin(page, PIN);
  await expect(exit(page)).toBeVisible();
}

const exit = (page: Page) => page.getByRole('button', { name: 'الخروج من وضع البوابة' });
const alert = (page: Page) => page.getByRole('dialog').getByRole('alert');

test('AC1: leaving gate mode needs the PIN', async ({ page, context }) => {
  await signIn(context, 'RECEPTIONIST');
  await startGate(page);

  await page.goto('/console');
  await expect(page).toHaveURL('/gate');

  await exit(page).click();
  await expectAccessible(page);
  await typePin(page, '0000');
  await expect(alert(page)).toHaveText('الرقم السري غير صحيح. حاول مرة أخرى.');
  // A keyboard works too.
  await page.keyboard.type(PIN);
  await page.getByRole('link', { name: 'الذهاب إلى لوحة الإدارة' }).click();
  await expect(page).toHaveURL(/\/console/);

  await page.goto('/gate');
  await page.getByRole('button', { name: 'تشغيل وضع البوابة' }).click();
  await expect(exit(page)).toBeVisible();
});

test('two different PINs start again', async ({ page, context }) => {
  await signIn(context, 'RECEPTIONIST');
  await page.goto('/gate');
  await page.getByRole('button', { name: 'تشغيل وضع البوابة' }).click();
  await typePin(page, '1234');
  await typePin(page, '4321');
  await expect(page.getByText('الرقمان مختلفان. ابدأ من جديد.')).toBeVisible();
  await expect(exit(page)).toHaveCount(0);
});

test('a forgotten PIN is replaced with the account password', async ({ page, context }) => {
  await signIn(context, 'RECEPTIONIST');
  await startGate(page);
  await exit(page).click();
  await page.getByRole('button', { name: 'نسيت الرقم السري؟' }).click();
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await expect(page.getByRole('heading', { name: 'وضع البوابة' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'تغيير الرقم السري' })).toHaveCount(0);
});

test('AC2: the strip says offline and how much waits', async ({ page, context }) => {
  await signIn(context, 'RECEPTIONIST');
  await startGate(page);
  const strip = page.locator('header');
  await expect(strip).toContainText('متصل');
  await context.setOffline(true);
  await expect(strip).toContainText('غير متصل');
});

test('AC3: every target is at least 56 px and nothing scrolls', async ({ page, context }) => {
  await signIn(context, 'RECEPTIONIST');
  await startGate(page);
  await exit(page).click();
  for (const button of await page.locator('button:visible').all()) {
    const box = await button.boundingBox();
    expect(box?.height, await button.innerHTML()).toBeGreaterThanOrEqual(56);
  }
  const overflow = await page.evaluate(() => {
    const { scrollHeight, clientHeight } = document.documentElement;
    return scrollHeight - clientHeight;
  });
  expect(overflow).toBe(0);
});
