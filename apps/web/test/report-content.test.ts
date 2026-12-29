import { describe, expect, test } from 'vitest';
import { contentOf, outdated, shownIn } from '@/components/reports/content';

const READ = { ar: 'نام', en: 'Slept' };

describe('saving a report in two languages', () => {
  test('a text that contradicts its rewritten translation goes, unless it is kept', () => {
    const now = { ...READ, ar: 'لم ينم' };
    expect(outdated(now, READ)).toBe('en');
    expect(contentOf(now, READ, false)).toEqual({ ar: 'لم ينم', en: null });
    expect(contentOf(now, READ, true)).toEqual({ ar: 'لم ينم', en: 'Slept' });
  });

  test('both stay when both were rewritten, or neither was', () => {
    const both = { ar: 'لم ينم', en: 'Did not sleep' };
    expect(contentOf(both, READ, false)).toEqual(both);
    expect(contentOf(READ, READ, false)).toEqual(READ);
  });

  test('emptying one language keeps the other', () => {
    expect(contentOf({ ar: ' ', en: 'Slept' }, READ, false)).toEqual({ ar: null, en: 'Slept' });
  });

  test('spaces alone are no text', () => {
    expect(contentOf({ ar: ' ', en: '' }, READ, false)).toBeNull();
    expect(outdated({ ...READ, ar: ' نام ' }, READ)).toBeNull();
  });
});

test('a reader gets their own language, or the one that is written', () => {
  expect(shownIn(READ, 'en')).toEqual({ language: 'en', text: 'Slept' });
  expect(shownIn({ ar: 'نام', en: null }, 'en')).toEqual({ language: 'ar', text: 'نام' });
});
