/**
 * The prompt of a daily report (KF-S5-AI-002; SAD §7.2 "Prompt layer").
 *
 * ANY CHANGE OF WHAT IS SENT NEEDS A NEW VERSION. A process does not start when the
 * version is registered with another hash, and `test/ai-evals.test.mjs` holds the hash of
 * each version. Change `words.ts` or `answerSchema`, and the prompt changes too.
 *
 * What is sent is less than SAD §7.2 allows: no name, no pseudonym and no date, because a
 * text can be written without them. Everything in it is one of our own words, so nobody
 * can give the model an instruction by typing it into a form.
 */
import { createHash } from 'node:crypto';

import { z } from 'zod';

import { canonicalJson, type JsonValue } from '../../../shared-kernel/audit/canonical-json.ts';
import { answerSchema, NAME, tagOf } from './check-draft.ts';
import type { Day, DayEvent, Language } from './day.ts';
import { AMOUNTS, AREAS, MEALS, MOODS, THINGS } from './words.ts';

export const PROMPT_ID = 'daily-report';
export const PROMPT_VERSION = '1.0.0';
/**
 * About what one draft takes, request and answer. It is held against the quota while the
 * request is under way; what was really used is booked after it.
 */
export const TOKENS_PER_DRAFT = 4000;

const vocabulary = (language: Language): string =>
  Object.entries({ ...MEALS, ...AMOUNTS, ...MOODS, ...AREAS, ...THINGS })
    .filter(([key]) => key !== 'EATING')
    .map(([key, words]) => `${key}: ${words[language][0]}`)
    .join('\n');

const NAMES: Readonly<Record<Language, string>> = { ar: 'Arabic', en: 'English' };
const LANGUAGE_RULES: Readonly<Record<Language, string>> = {
  ar: 'Arabic: simple Modern Standard Arabic that a parent in Egypt reads easily, with no Latin letters. Nobody told you whether the child is a boy or a girl. Use nominal sentences, such as "الغداء: الكمية كلها" or "كان المزاج في هدوء", and no verb, adjective or pronoun that shows it.',
  en: 'English: plain and warm, with no Arabic letters. Nobody told you whether the child is a boy or a girl, so use the name or no pronoun.',
};

export function systemPrompt(languages: readonly Language[]): string {
  return `You write the daily report that a nursery sends to the family of a young child. A teacher reads and corrects it before the family sees it.

You get the events that the teachers logged today, as JSON, oldest first. Each has an id. Write a short text that tells them, in ${languages.map((it) => NAMES[it]).join(' and in ')}. The answer has one list of sentences for each language, and with each sentence the ids of the events that it tells.

Rules:
- Tell every event, in each language. Several events of one kind belong in one sentence.
- Tell nothing else. No event, cause, feeling, detail or comparison that is not in the events. No greeting, no closing, no advice and no praise.
- Use the words of the list below for what the events hold, because a program checks them.
- For each meal say which one it was and how much was eaten, also when nothing was eaten. Say it as a fact, without blame or worry.
- Say when a nap began and ended, with the times as they are given, such as 13:05. Leave out the times of other events.
- Say how often the diaper was changed only as a number that is right.
- A NOTE event means that the nursery left a note beside the report. Say that there is one. You do not know what is in it.
- Never mention medicine, illness, injuries or accidents. If the mood is UNWELL, use the word of the list and nothing more.
- Write ${NAME} where the name of the child belongs. Use it once or twice.
- Plain sentences only: no lists, emoji, headings or markup.

${languages.map((it) => LANGUAGE_RULES[it]).join('\n')}

${languages.map((it) => `Words in ${NAMES[it]}:\n${vocabulary(it)}`).join('\n\n')}`;
}

/** Names every field, so that a new one is never sent along unnoticed. */
function sentOf(event: DayEvent, index: number): JsonValue {
  const id = tagOf(index);
  switch (event.type) {
    case 'MEAL':
      return { id, type: event.type, meal: event.meal, amount_eaten: event.amount_eaten };
    case 'NAP':
      return { id, type: event.type, from: event.at, until: event.until, minutes: event.minutes };
    case 'DIAPER':
      return { id, type: event.type, changed: event.kind !== 'DRY' };
    case 'MOOD':
      return { id, type: event.type, mood: event.mood };
    case 'LEARNING':
      return { id, type: event.type, area: event.area };
    case 'NOTE':
      return { id, type: event.type };
  }
}

export const userPrompt = ({ events }: Pick<Day, 'events'>): string =>
  canonicalJson({ events: events.map(sentOf) });

/** One event of every shape, so that the hash follows the shape of what is sent. */
const SAMPLE: readonly DayEvent[] = [
  { type: 'MEAL', at: '08:00', meal: 'BREAKFAST', amount_eaten: 'ALL' },
  { type: 'NAP', at: '12:00', until: '13:00', minutes: 60 },
  { type: 'DIAPER', at: '13:10', kind: 'WET' },
  { type: 'MOOD', at: '13:20', mood: 'HAPPY' },
  { type: 'LEARNING', at: '13:30', area: 'ART' },
  { type: 'NOTE', at: '13:40' },
];
const EVERY_LANGUAGE = ['ar', 'en'] as const;
/** Of everything that is the same for every child. */
export const PROMPT_HASH: string = createHash('sha256')
  .update(
    canonicalJson({
      systems: [EVERY_LANGUAGE, ['ar'], ['en']].map((it) => systemPrompt(it as Language[])),
      schema: z.toJSONSchema(answerSchema(EVERY_LANGUAGE)) as JsonValue,
      input: userPrompt({ events: SAMPLE }),
    }),
  )
  .digest('hex');
