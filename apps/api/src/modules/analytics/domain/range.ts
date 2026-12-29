/** Which days a question is about (KF-S7-ANLY-003). */
import { dayOf, daysBetween, daysLater, isoDay } from '../../../shared-kernel/time/calendar.ts';

export const MAX_DAYS = 92;

export interface Range {
  readonly from: string;
  /** Included. */
  readonly to: string;
}

export interface RangeProblem {
  readonly pointer: string;
  readonly code: string;
  readonly message: string;
}

/** The month so far, unless something else was asked for. */
export function rangeOf(
  asked: { readonly from: string | undefined; readonly to: string | undefined },
  today: string,
): Range {
  const to = asked.to ?? today;
  return { from: asked.from ?? `${to.slice(0, 7)}-01`, to };
}

export function checkRange({ from, to }: Range, today: string): RangeProblem | null {
  const problem = (name: string, message: string) => ({
    pointer: `/filter[${name}]`,
    code: 'range',
    message,
  });
  if (to > today) return problem('to', 'must not be in the future');
  if (from > to) return problem('from', 'must not be after filter[to]');
  if (from < daysLater(to, 1 - MAX_DAYS)) return problem('from', `at most ${MAX_DAYS} days`);
  return null;
}

/** For a part of a month from its first day, the same days of the month before. */
export function periodBefore({ from, to }: Range): Range {
  if (from.endsWith('-01') && from.slice(0, 7) === to.slice(0, 7)) {
    const last = daysLater(from, -1);
    const first = `${last.slice(0, 7)}-01`;
    const same = isoDay(
      new Date(dayOf(first).getTime() + dayOf(to).getTime() - dayOf(from).getTime()),
    );
    // A whole month is compared with a whole month, and never with days of itself.
    const isWhole = daysLater(to, 1).endsWith('-01');
    return { from: first, to: isWhole || same > last ? last : same };
  }
  const days = daysBetween(from, to).length;
  return { from: daysLater(from, -days), to: daysLater(from, -1) };
}
