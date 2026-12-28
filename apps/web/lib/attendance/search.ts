import type { RosterChild } from './types';

/** API and gate alike: one letter matches half the nursery. */
export const MIN_QUERY = 2;

/** Spellings that people mix when they type an Arabic name count as the same letter. */
const fold = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u0610-\u061a\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .trim();

/** Every typed word must begin a word of the name, in either language. */
export function searchChildren(
  children: Iterable<RosterChild>,
  query: string,
  locale: 'ar' | 'en',
): RosterChild[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.join('').length < MIN_QUERY) return [];
  const matches = (name: string) => {
    const parts = fold(name).split(/\s+/);
    return words.every((word) => parts.some((part) => part.startsWith(word)));
  };
  return [...children]
    .filter(({ name }) => matches(name.ar) || matches(name.en))
    .sort((a, b) => a.name[locale].localeCompare(b.name[locale], locale));
}

/** The code on a child's card. It says who the child is and allows nothing. */
const CODE = /^KF1:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
export const childCode = (childId: string): string => `KF1:${childId}`;
export const childIdFrom = (code: string): string | null =>
  CODE.exec(code.trim())?.[1]?.toLowerCase() ?? null;
