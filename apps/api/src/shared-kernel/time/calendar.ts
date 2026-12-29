/** Calendar days and the clock on the wall, in the time zone of a branch. */

export const DAY_MS = 86_400_000;

/** A date column: midnight UTC of a calendar day. */
export const dayOf = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
export const isoDay = (day: Date): string => day.toISOString().slice(0, 10);

/** The calendar day at the nursery, whatever the server's clock says. */
export const todayIn = (timezone: string, now = new Date()): Date =>
  dayOf(new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(now));

/** Minutes since midnight on the wall. A `time` column gives them with `UTC`. */
export function minutesIn(timezone: string, at: Date): number {
  const [hour, minute] = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(at)
    .split(':');
  return Number(hour) * 60 + Number(minute);
}

/** The moment the clock on the wall shows these minutes since midnight on that day. */
export function momentOf(timezone: string, day: Date, minutes: number): Date {
  const start = startOfDay(timezone, day);
  const guess = new Date(start.getTime() + minutes * 60_000);
  // The clocks may have changed since midnight, or at it.
  const off = minutes - minutesIn(timezone, guess);
  return new Date(Math.max(guess.getTime() + off * 60_000, start.getTime()));
}

/** A PostgreSQL `time` column, which arrives as a Date on 1970-01-01, UTC. */
export const fromTimeColumn = (value: Date): string => value.toISOString().slice(11, 16);

/** The other way round. */
export const toTimeColumn = (time: string): Date => new Date(`1970-01-01T${time}:00.000Z`);

/**
 * The first moment of a calendar day at the nursery. It is not always 00:00: in Egypt the
 * clocks go forward at midnight.
 */
export function startOfDay(timezone: string, day: Date): Date {
  // No zone is further than 14 hours from UTC.
  let before = day.getTime() - 15 * 3_600_000;
  let from = day.getTime() + 15 * 3_600_000;
  while (from - before > 1000) {
    const middle = Math.floor((before + from) / 2000) * 1000;
    if (todayIn(timezone, new Date(middle)) < day) before = middle;
    else from = middle;
  }
  return new Date(from);
}

/** A calendar day and the moments between which it is that day. `end` is left out. */
export interface DaySpan {
  readonly date: string;
  readonly start: Date;
  readonly end: Date;
}

/** Days that follow each other, in one time zone. */
export function spansOf(timezone: string, days: readonly string[]): DaySpan[] {
  const starts = new Map<string, Date>();
  const startOf = (date: string): Date => {
    const known = starts.get(date) ?? startOfDay(timezone, dayOf(date));
    starts.set(date, known);
    return known;
  };
  return days.map((date) => ({ date, start: startOf(date), end: startOf(daysLater(date, 1)) }));
}

export const daysLater = (date: string, days: number): string =>
  isoDay(new Date(dayOf(date).getTime() + days * DAY_MS));

/** Both included. Nothing when `to` is before `from`. */
export function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = daysLater(day, 1)) days.push(day);
  return days;
}
