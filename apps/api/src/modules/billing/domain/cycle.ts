/** The billing cycle: from the nursery's day in one month to the day before it in the next. */
import { DAY_MS, dayOf } from '../../../shared-kernel/time/calendar.ts';

export interface Period {
  readonly from: Date;
  /** Included. */
  readonly to: Date;
}
export interface Cycle extends Period {
  /** Such as 2026-07. */
  readonly month: string;
}

const monthsAfter = (month: string, count: number): string => {
  const date = dayOf(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + count);
  return date.toISOString().slice(0, 7);
};
const twoDigits = (value: number): string => String(value).padStart(2, '0');

/** The day is at most 28, so that every month has it. */
export function cycleOf(month: string, cycleDay: number): Cycle {
  const start = (of: string) => dayOf(`${of}-${twoDigits(cycleDay)}`);
  return {
    month,
    from: start(month),
    to: new Date(start(monthsAfter(month, 1)).getTime() - DAY_MS),
  };
}

/** The cycle that this day is in. */
export function cycleAt(day: Date, cycleDay: number): Cycle {
  const month = day.toISOString().slice(0, 7);
  return cycleOf(day.getUTCDate() < cycleDay ? monthsAfter(month, -1) : month, cycleDay);
}

export const cycleBefore = (month: string, count = 1): string => monthsAfter(month, -count);

/** Nobody bills further ahead by mistake. */
export const isTooEarly = (cycle: Cycle, today: Date): boolean =>
  cycle.month > monthsAfter(today.toISOString().slice(0, 7), 3);

/** Null when they have no day in common. An end of null is open. */
export function overlap(
  a: Period,
  b: { readonly from: Date; readonly to: Date | null },
): Period | null {
  const from = a.from > b.from ? a.from : b.from;
  const to = b.to === null || a.to < b.to ? a.to : b.to;
  return from <= to ? { from, to } : null;
}

export const daysIn = ({ from, to }: Period): number =>
  Math.round((to.getTime() - from.getTime()) / DAY_MS) + 1;

/** The months of the cycle that this day is in, and of the one before it. */
export function cycleOfDay(
  day: string,
  cycleDay: number,
): { readonly current: string; readonly previous: string } {
  const { month } = cycleAt(dayOf(day), cycleDay);
  return { current: month, previous: cycleBefore(month) };
}
