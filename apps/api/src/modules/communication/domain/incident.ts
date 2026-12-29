/** The rules of an incident (BR-14), without a database. */
import type { IncidentSeverity, IncidentStatus } from '@kf/contracts';

import type { ProblemItem } from '../../../shared-kernel/errors/app-error.ts';
import { DAY_MS } from '../../../shared-kernel/time/calendar.ts';

export const WAITING: readonly IncidentStatus[] = ['FILED', 'UNDER_REVIEW'];
export const isWaiting = (status: IncidentStatus): boolean => WAITING.includes(status);

const MAX_AGE_DAYS = 7;
/** The clock of a tablet may run ahead a little. */
const SKEW_MS = 5 * 60_000;

/** Not in the future, and at most seven days before it was filed. */
export function checkTime(at: Date, filedAt: Date, pointer = '/occurred_at'): ProblemItem | null {
  if (at.getTime() > filedAt.getTime() + SKEW_MS)
    return { pointer, code: 'future', message: 'must not be in the future' };
  if (at.getTime() < filedAt.getTime() - MAX_AGE_DAYS * DAY_MS)
    return { pointer, code: 'too_old', message: `must be within ${MAX_AGE_DAYS} days` };
  return null;
}

/** A call to the family comes after what it is about. */
export function checkCall(at: Date, occurredAt: Date, now: Date): ProblemItem | null {
  const pointer = '/contacted_at';
  if (at.getTime() > now.getTime() + SKEW_MS)
    return { pointer, code: 'future', message: 'must not be in the future' };
  if (at < occurredAt)
    return { pointer, code: 'before_incident', message: 'must not be before the incident' };
  return null;
}

export const needsCall = (severity: IncidentSeverity): boolean => severity === 'SERIOUS';

export interface Named {
  readonly nameAr: string;
  readonly nameEn: string;
}

/** One spelling for the many of Arabic, and words with nothing between them but a space. */
const plain = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\p{M}\u0640]/gu, '')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const wordsOf = (text: string): readonly string[] => plain(text).split(' ');
/** What Arabic writes on to the front of a name: "and Laila", "to Laila". */
const PREFIX = /^[وف]?[بلك]?/;
const ARABIC = /^\p{Script=Arabic}+$/u;

/**
 * Whether the text names a child of the same event other than the one it is about. Their
 * first name is enough. Two children of the same first name cannot be told apart, so it
 * says nothing then.
 */
export function namesAnother(text: string, own: Named, others: readonly Named[]): boolean {
  const firstOf = (child: Named) =>
    [child.nameAr, child.nameEn].map((name) => wordsOf(name)[0]!).filter((name) => name !== '');
  const mine = new Set(firstOf(own));
  const names = new Set(others.flatMap(firstOf).filter((name) => !mine.has(name)));
  return wordsOf(text).some((word) => {
    if (names.has(word)) return true;
    if (!ARABIC.test(word)) return false;
    const [front] = PREFIX.exec(word)!;
    // Every shorter front too: the و of وليد is his own.
    return [...front].some((_, i) => names.has(word.slice(i + 1)));
  });
}
