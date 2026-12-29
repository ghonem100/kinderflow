/** When the drafts of a day are written without anybody asking (KF-S4-RPT-006). */
import { minutesIn, todayIn } from '../../../shared-kernel/time/calendar.ts';

export interface Closing {
  readonly timezone: string;
  /** A `time` column. */
  readonly closingTime: Date;
}

/** From some time before closing on, and for a day that is over: a tablet was offline. */
export function isDraftDue(
  date: Date,
  { timezone, closingTime }: Closing,
  leadMinutes: number,
  now: Date,
): boolean {
  const today = todayIn(timezone, now);
  if (date.getTime() !== today.getTime()) return date < today;
  return minutesIn(timezone, now) >= minutesIn('UTC', closingTime) - leadMinutes;
}
