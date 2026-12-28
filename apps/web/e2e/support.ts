import AxeBuilder from '@axe-core/playwright';
import { expect, type BrowserContext, type Page } from '@playwright/test';
import { STUB_ROLE_COOKIE } from '../lib/session';
import type { Role } from '../lib/surfaces';

export async function signIn(context: BrowserContext, role: Role): Promise<void> {
  await context.addCookies([
    { name: STUB_ROLE_COOKIE, value: role, domain: 'localhost', path: '/' },
  ]);
}

/** Design §13: no axe violations at WCAG 2.1 AA. */
export async function expectAccessible(page: Page): Promise<void> {
  // Next.js swaps the title element during a refresh; let it settle first.
  await expect(page).toHaveTitle(/./);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.html)])).toEqual([]);
}
