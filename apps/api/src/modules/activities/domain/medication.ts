/** When a dose may be given (KF-S4-ACT-006; Domain §2.5). A trigger checks it again. */
import type { MedicationAuthorizationStatus } from '@kf/contracts';

import type { ProblemItem } from '../../../shared-kernel/errors/app-error.ts';
import {
  DAY_MS,
  dayOf,
  fromTimeColumn,
  minutesIn,
  startOfDay,
} from '../../../shared-kernel/time/calendar.ts';

export interface Permit {
  readonly status: MedicationAuthorizationStatus;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly windowStart: Date;
  readonly windowEnd: Date;
}

export const isOnItsDays = ({ startsAt, endsAt }: Permit, now: Date): boolean =>
  startsAt <= now && now <= endsAt;
/** Approved, and today is one of its days. */
export const isEffective = (permit: Permit, now: Date): boolean =>
  permit.status === 'APPROVED' && isOnItsDays(permit, now);

type Place = 'before' | 'inside' | 'after';
/** The last minute counts whole. */
export function placeInWindow(permit: Permit, timezone: string, now: Date): Place {
  const at = minutesIn(timezone, now);
  if (at < minutesIn('UTC', permit.windowStart)) return 'before';
  return at <= minutesIn('UTC', permit.windowEnd) ? 'inside' : 'after';
}

export const windowOf = ({ windowStart, windowEnd }: Permit): string =>
  `${fromTimeColumn(windowStart)} to ${fromTimeColumn(windowEnd)}`;

/** Null: the dose may be given now. */
export function refusalOf(
  permit: Permit,
  { timezone, now, givenToday }: { timezone: string; now: Date; givenToday: boolean },
): ProblemItem | null {
  const no = (code: string, message: string): ProblemItem => ({
    pointer: '/authorization_id',
    code,
    message,
  });
  if (permit.status === 'PENDING')
    return no('not_approved', 'the branch manager has to approve first');
  if (permit.status === 'REVOKED') return no('revoked', 'this authorization was withdrawn');
  if (!isOnItsDays(permit, now)) return no('outside_dates', 'today is not one of its days');
  if (givenToday) return no('already_given', 'the dose of today was given');
  if (placeInWindow(permit, timezone, now) !== 'inside')
    return no('outside_window', `may be given from ${windowOf(permit)}`);
  return null;
}

/** From the first moment of the first day to the last moment of the last. */
export const daysToInstants = (from: string, until: string, timezone: string) => ({
  startsAt: startOfDay(timezone, dayOf(from)),
  endsAt: new Date(startOfDay(timezone, new Date(dayOf(until).getTime() + DAY_MS)).getTime() - 1),
});

export interface Days {
  readonly valid_from: string;
  readonly valid_until: string;
  readonly window_start: string;
  readonly window_end: string;
}
export function checkDays(
  { valid_from: from, valid_until: until, window_start: start, window_end: end }: Days,
  today: Date,
): ProblemItem | null {
  if (end <= start)
    return { pointer: '/window_end', code: 'too_early', message: 'must be after window_start' };
  const last = new Date(dayOf(from));
  last.setUTCFullYear(last.getUTCFullYear() + 1);
  const wrong = (code: string, message: string) => ({ pointer: '/valid_until', code, message });
  if (until < from) return wrong('too_early', 'must not be before valid_from');
  if (dayOf(until) < today) return wrong('in_past', 'must not be in the past');
  if (dayOf(until) > last) return wrong('too_late', 'must be within a year of valid_from');
  return null;
}
