/**
 * What a new event means for a day (BR-01, BR-11; API Contract §5; KF-S3-ATT-003, -004,
 * KF-S3-SYNC-003, -004). Online and offline events are judged by the same function; only
 * the answer differs. The database checks the order once more.
 */
import type { AttendanceDirection, ErrorCode } from '@kf/contracts';

import { DAY_MS, minutesIn, todayIn } from '../../../shared-kernel/time/calendar.ts';

export interface Entry {
  readonly direction: AttendanceDirection;
  readonly occurredAt: Date;
}

export type DayState = 'absent' | 'present' | 'left';

/** `entries` are in order, here and below. */
export function stateOf(entries: readonly Entry[]): DayState {
  const last = entries.at(-1);
  if (!last) return 'absent';
  return last.direction === 'CHECK_IN' ? 'present' : 'left';
}

/** The entry that a new one would clash with. Null: it clashes with the start of the day. */
export type Clash<E extends Entry> = { readonly with: E | null };

export function clashOf<E extends Entry>(
  entries: readonly E[],
  { direction, occurredAt }: Entry,
): Clash<E> | null {
  const before = entries.filter((entry) => entry.occurredAt <= occurredAt).at(-1);
  const after = entries.find((entry) => entry.occurredAt > occurredAt);
  if ((before?.direction ?? 'CHECK_OUT') === direction) return { with: before ?? null };
  return after?.direction === direction ? { with: after } : null;
}

/** The first entry that is out of turn. */
export const firstBreak = <E extends Entry>(entries: readonly E[]): E | null =>
  entries.find((entry, i) => entry.direction === (entries[i - 1]?.direction ?? 'CHECK_OUT')) ??
  null;

/** Two devices that record the same thing at about the same time. */
export const DUPLICATE_WINDOW_MS = 2 * 60_000;

/**
 * Only an entry that the event would clash with can be the same thing. A child who left in
 * between and came back within the window is no repeat.
 */
export function repeatedBy<E extends Entry>(entries: readonly E[], event: Entry): E | null {
  const entry = clashOf(entries, event)?.with;
  return entry &&
    Math.abs(entry.occurredAt.getTime() - event.occurredAt.getTime()) <= DUPLICATE_WINDOW_MS
    ? entry
    : null;
}

export type Verdict<E extends Entry> =
  | { readonly kind: 'apply' }
  | { readonly kind: 'repeats'; readonly entry: E }
  | { readonly kind: 'wait'; readonly code: ErrorCode; readonly clash?: Clash<E> };

export interface Case<E extends Entry> {
  readonly event: Entry;
  readonly entries: readonly E[];
  /** A check-out with somebody who may not collect the child, or with nobody. */
  readonly refused: 'PICKUP_NOT_AUTHORIZED' | 'VAL_PICKUP_PERSON_REQUIRED' | null;
  readonly dayClosed: boolean;
  /** The person who is said to have recorded it may not do that for this child. */
  readonly mayRecord: boolean;
  /** The device's clock is more than a day off, so its times say nothing. */
  readonly clockIsOff: boolean;
}

/** In this order, because the first reason is the one a manager sees. */
export function judge<E extends Entry>(it: Case<E>): Verdict<E> {
  if (it.refused) return { kind: 'wait', code: it.refused };
  if (!it.mayRecord) return { kind: 'wait', code: 'PERMISSION_DENIED' };
  if (it.clockIsOff) return { kind: 'wait', code: 'SYNC_CLOCK_SKEW' };
  if (it.dayClosed) return { kind: 'wait', code: 'STATE_TRANSITION_INVALID' };
  const entry = repeatedBy(it.entries, it.event);
  if (entry) return { kind: 'repeats', entry };
  const clash = clashOf(it.entries, it.event);
  if (clash) return { kind: 'wait', code: 'ATTENDANCE_SEQUENCE_CONFLICT', clash };
  return { kind: 'apply' };
}

export interface BranchHours {
  readonly timezone: string;
  /** Minutes after midnight. */
  readonly closesAt: number;
  readonly graceMinutes: number;
}

/** Minutes after closing time on `day`, once past the grace. */
export function lateBy(
  { timezone, closesAt, graceMinutes }: BranchHours,
  day: Date,
  at: Date,
): number | null {
  const late = daysSince(day, timezone, at) * 1440 + minutesIn(timezone, at) - closesAt;
  return late > graceMinutes ? late : null;
}

/** When yesterday ends: until then, a child may still be collected from it. */
export const DAY_ENDS_AT = 3 * 60;
export const isSmallHours = (timezone: string, at: Date): boolean =>
  minutesIn(timezone, at) < DAY_ENDS_AT;

const daysSince = (day: Date, timezone: string, at: Date): number =>
  Math.round((todayIn(timezone, at).getTime() - day.getTime()) / DAY_MS);

/** Whether something at this moment belongs to `day`. */
export function isWithin(day: Date, timezone: string, at: Date): boolean {
  const days = daysSince(day, timezone, at);
  return days === 0 || (days === 1 && isSmallHours(timezone, at));
}
export const isOver = (day: Date, timezone: string, now: Date): boolean =>
  daysSince(day, timezone, now) > 0 && !isWithin(day, timezone, now);
