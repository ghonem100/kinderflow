/**
 * KF-S3-QA-004: identify, confirm, ready for the next child, in a branch of 90.
 *
 * The test measures what the app takes. What a person takes is a fixed allowance,
 * because a robot's typing proves nothing: reading the list, the alert and the
 * name, and four letters at a tablet's keyboard. Timing real staff is still owed.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { PEANUTS, child, fakeAttendance, inGateMode } from './attendance-api';
import { signIn } from './support';

const RUNS = 20;
const PERSON_MS = 6_500;
const LIMIT = { median: 10_000, p90: 13_000 };

test.use({ viewport: { width: 1024, height: 768 } });

const BRANCH = Array.from({ length: 90 }, (_, n) =>
  child(
    n + 1,
    `طفل${n + 10} أحمد`,
    `Child${n + 10} Ahmed`,
    n % 5 === 0 ? { alerts: [PEANUTS] } : {},
  ),
);

async function oneCheckIn(page: Page, n: number): Promise<number> {
  const search = page.getByRole('textbox', { name: 'اسم الطفل' });
  const start = performance.now();
  await search.fill(`طفل${n + 10}`);
  await page.getByRole('listitem').getByRole('button').click();
  if (n % 5 === 0) await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'تسجيل الحضور' }).click();
  // Ready means that the flash is over and the field takes the next name.
  await expect(page.getByText(/^تم تسجيل حضور/)).toBeVisible();
  await expect(page.getByText(/^تم تسجيل حضور/)).toBeHidden();
  await expect(search).toBeFocused();
  return performance.now() - start;
}

async function measure(context: BrowserContext, page: Page, offline: boolean) {
  await signIn(context, 'RECEPTIONIST');
  await inGateMode(context);
  await fakeAttendance(context, BRANCH);
  await page.goto('/gate');
  await expect(page.locator('header')).toContainText('فرع المعادي');
  if (offline) await context.setOffline(true);
  const times: number[] = [];
  for (let n = 0; n < RUNS; n += 1) times.push(await oneCheckIn(page, n));
  times.sort((a, b) => a - b);
  const at = (share: number) => Math.round(times[Math.ceil(RUNS * share) - 1] ?? Infinity);
  return { median: at(0.5), p90: at(0.9) };
}

for (const mode of ['online', 'offline'] as const) {
  test(`check-in takes at most 10 s, ${mode}`, async ({ page, context }, testInfo) => {
    const app = await measure(context, page, mode === 'offline');
    const text = `${mode}: app median ${app.median} ms, p90 ${app.p90} ms; with a person ${app.median + PERSON_MS} and ${app.p90 + PERSON_MS} ms`;
    testInfo.annotations.push({ type: 'timing', description: text });
    console.log(text);
    expect(app.median + PERSON_MS).toBeLessThanOrEqual(LIMIT.median);
    expect(app.p90 + PERSON_MS).toBeLessThanOrEqual(LIMIT.p90);
  });
}
