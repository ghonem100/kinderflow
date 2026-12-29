/**
 * Whether the answer of a model may become a draft (KF-S5-AI-005; SAD §7.2 "Output
 * safety"). It is strict on purpose. A good text that is refused costs a second request,
 * or a draft by the template. A bad one that passes tells a family something that did not
 * happen.
 *
 * Problems are names, without the text, so that they can be logged.
 */
import { z } from 'zod';

import type { DayEvent, DayText, Language } from './day.ts';
import {
  CLAIMS,
  DIAPER_CLAIMS,
  FORBIDDEN,
  MEAL_CLAIMS,
  plain,
  saidOf,
  says,
  tokensOf,
} from './words.ts';

/** The model writes this in place of the child's name, which it never gets. */
export const NAME = '{name}';
const MAX_SENTENCES = 40;
const MAX_TEXT = 3500;

export const answerSchema = (languages: readonly Language[]) =>
  z.strictObject(
    Object.fromEntries(
      languages.map((language) => [
        language,
        z.array(z.strictObject({ text: z.string(), events: z.array(z.string()) })),
      ]),
    ) as Record<
      Language,
      z.ZodArray<z.ZodObject<{ text: z.ZodString; events: z.ZodArray<z.ZodString> }>>
    >,
  );

export type Checked =
  | { readonly text: DayText; readonly problem?: never }
  | { readonly text?: never; readonly problem: string };

export const tagOf = (index: number): string => `e${index + 1}`;

export function checkDraft(
  answer: unknown,
  events: readonly DayEvent[],
  languages: readonly Language[],
): Checked {
  const parsed = answerSchema(languages).safeParse(answer);
  if (!parsed.success) return { problem: 'schema' };
  const byTag = new Map(events.map((event, i) => [tagOf(i), event]));
  const text: { ar: string | null; en: string | null } = { ar: null, en: null };
  for (const language of languages) {
    const sentences = parsed.data[language];
    if (sentences.length === 0 || sentences.length > MAX_SENTENCES) return { problem: 'length' };
    const told = new Set<string>();
    for (const sentence of sentences) {
      const about = [...new Set(sentence.events)].map((tag) => byTag.get(tag));
      if (about.length === 0) return { problem: 'no_event' };
      if (about.includes(undefined)) return { problem: 'unknown_event' };
      const problem = problemOf(sentence.text, about as DayEvent[], language);
      if (problem !== null) return { problem };
      for (const tag of sentence.events) told.add(tag);
    }
    if (told.size !== events.length) return { problem: 'event_missing' };
    const whole = sentences.map((sentence) => sentence.text.trim()).join(' ');
    if (whole.length > MAX_TEXT) return { problem: 'length' };
    text[language] = whole;
  }
  return { text };
}

function problemOf(text: string, about: readonly DayEvent[], language: Language): string | null {
  const said = text.replaceAll(NAME, ' ');
  if (!/^[\p{L}\p{M}\p{N} .,:;!?،؛؟()'’"«»–-]+$/u.test(said) || said.trim() === '')
    return 'characters';
  if (language === 'ar' ? /\p{Script=Latin}/u.test(said) : /\p{Script=Arabic}/u.test(said))
    return 'language';
  if (!new RegExp(`\\p{Script=${language === 'ar' ? 'Arabic' : 'Latin'}}`, 'u').test(said))
    return 'language';
  const tokens = tokensOf(said);
  if (says(tokens, FORBIDDEN[language])) return 'forbidden';
  const has = (type: DayEvent['type']) => about.some((event) => event.type === type);
  const claims = [
    ...CLAIMS,
    ...(has('MEAL') ? MEAL_CLAIMS : []),
    ...(has('DIAPER') ? DIAPER_CLAIMS : []),
  ];
  for (const [words, bears] of claims)
    if (says(tokens, words[language]) && !about.some(bears)) return 'invented';
  for (const event of about)
    if (saidOf(event).some((words) => !says(tokens, words[language]))) return 'not_told';
  const allowed = numbersOf(about);
  if (numbersIn(said, language).some((number) => !allowed.has(number))) return 'number';
  return null;
}

/** What may be counted or read from the clock. */
function numbersOf(about: readonly DayEvent[]): ReadonlySet<string> {
  const numbers = new Set<string>();
  for (const event of about) {
    const count = about.filter(({ type }) => type === event.type).length;
    numbers.add(String(count));
    if (event.type === 'DIAPER')
      numbers.add(String(about.filter((it) => it.type === 'DIAPER' && it.kind !== 'DRY').length));
    if (event.type === 'NAP') {
      numbers.add(event.at);
      numbers.add(event.until);
      numbers.add(String(event.minutes));
      if (event.minutes >= 60) numbers.add(String(Math.floor(event.minutes / 60)));
      numbers.add(String(event.minutes % 60));
    }
  }
  return numbers;
}

/** Counting words. "One" is left out, because it is more often no number. */
const SPELLED: Readonly<Record<Language, Readonly<Record<string, string>>>> = {
  en: {
    ...{ two: '2', twice: '2', three: '3', four: '4', five: '5', six: '6', seven: '7' },
    ...{ eight: '8', nine: '9', ten: '10', half: '30', quarter: '15' },
  },
  ar: {
    ...{ مرتان: '2', مرتين: '2', ساعتان: '2', ساعتين: '2', دقيقتان: '2', دقيقتين: '2' },
    ...{ ثلاث: '3', ثلاثه: '3', اربع: '4', اربعه: '4', خمس: '5', خمسه: '5', ست: '6', سته: '6' },
    ...{ سبع: '7', سبعه: '7', ثماني: '8', ثمانيه: '8', تسع: '9', تسعه: '9', عشر: '10' },
    ...{ عشره: '10', نصف: '30', ربع: '15' },
  },
};

function numbersIn(text: string, language: Language): string[] {
  const digits = plain(text).match(/\d+(?::\d+)*/g) ?? [];
  const spelled = tokensOf(text).flatMap((forms) => {
    const form = forms.find((it) => Object.hasOwn(SPELLED[language], it));
    return form === undefined ? [] : [SPELLED[language][form]!];
  });
  return [...digits, ...spelled];
}
