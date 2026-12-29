/** KF-S7-QA-004: what a browser is told about our pages, and that it is obeyed. */
import { expect, test } from '@playwright/test';
import { signIn } from './support';

test('every page has a policy with a nonce of its own', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  const nonces = new Set<string>();
  for (const path of ['/login', '/console', '/not-there', '/offline', '/teacher']) {
    const headers = (await page.goto(path))!.headers();
    const policy = headers['content-security-policy'] ?? '';
    expect(policy, path).toContain("frame-ancestors 'none'");
    expect(/script-src ([^;]*)/.exec(policy)![1], path).not.toContain('unsafe');
    expect(headers['strict-transport-security'], path).toMatch(/^max-age=63072000/);
    expect(headers['x-content-type-options'], path).toBe('nosniff');
    nonces.add(/'nonce-([^']+)'/.exec(policy)![1]!);
  }
  expect(nonces.size).toBe(5);
});

test('a script that got into a page does not run', async ({ page }) => {
  await page.goto('/login');
  const refused = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        addEventListener('securitypolicyviolation', (event) => {
          resolve(event.effectiveDirective);
        });
        document.body.insertAdjacentHTML('beforeend', '<img src="/x" onerror="window.owned = 1">');
      }),
  );
  expect(refused).toBe('script-src-attr');
  expect(await page.evaluate(() => 'owned' in window)).toBe(false);
});
