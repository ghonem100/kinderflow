import type { ReportContent } from './data';

export type Language = 'ar' | 'en';
export const otherOf = (language: Language): Language => (language === 'ar' ? 'en' : 'ar');

/** The text as it stands in the two boxes. An empty box means "not written in this language". */
export type Texts = Readonly<Record<Language, string>>;

export const textsOf = (content: ReportContent | null): Texts => ({
  ar: content?.ar ?? '',
  en: content?.en ?? '',
});

/** The languages that were changed since the report was read. */
export const changedIn = (now: Texts, read: Texts): Language[] =>
  (['ar', 'en'] as const).filter((language) => now[language].trim() !== read[language].trim());

/**
 * The language that no longer says what the other one says: one text was rewritten
 * and this one was not. Null when both agree or only one is written.
 */
export function outdated(now: Texts, read: Texts): Language | null {
  const changed = changedIn(now, read);
  const [only] = changed;
  if (changed.length !== 1 || !only) return null;
  const other = otherOf(only);
  return now[only].trim() && now[other].trim() ? other : null;
}

/** What to save. A text that contradicts its translation is dropped unless the writer keeps it. */
export function contentOf(now: Texts, read: Texts, keep: boolean): ReportContent | null {
  const drop = keep ? null : outdated(now, read);
  const take = (language: Language) => (language === drop ? null : now[language].trim() || null);
  const content = { ar: take('ar'), en: take('en') };
  return content.ar === null && content.en === null ? null : content;
}

/** The reader's language, or the other one when it is not written. */
export function shownIn(
  content: ReportContent,
  language: Language,
): { readonly language: Language; readonly text: string } {
  const other = otherOf(language);
  const own = content[language];
  return own === null ? { language: other, text: content[other] ?? '' } : { language, text: own };
}
