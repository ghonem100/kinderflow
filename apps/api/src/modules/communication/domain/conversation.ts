/** The rules of messages (BR-18, FL-09), without a database. */
import { DAY_MS, minutesIn, momentOf, todayIn } from '../../../shared-kernel/time/calendar.ts';

export const RECALL_MS = 15 * 60_000;
export const ESCALATION_MS = 60 * 60_000;

export interface QuietHours {
  readonly timezone: string;
  /** `time` columns. */
  readonly quietHoursStart: Date;
  readonly quietHoursEnd: Date;
}

/** When the quiet hours that it is in now end, or null outside of them. */
export function quietUntil(
  { timezone, quietHoursStart, quietHoursEnd }: QuietHours,
  now: Date,
): Date | null {
  const [start, end] = [minutesIn('UTC', quietHoursStart), minutesIn('UTC', quietHoursEnd)];
  const at = minutesIn(timezone, now);
  const isQuiet = start < end ? at >= start && at < end : at >= start || at < end;
  if (!isQuiet) return null;
  const today = todayIn(timezone, now);
  // In the evening they end tomorrow.
  const day = at < end ? today : new Date(today.getTime() + DAY_MS);
  return momentOf(timezone, day, end);
}
