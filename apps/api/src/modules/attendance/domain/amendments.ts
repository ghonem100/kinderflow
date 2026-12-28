/** What a correction may say (BR-12; KF-S3-ATT-006). */
import type { AttendanceDirection } from '@kf/contracts';

import { isWithin } from './day.ts';

export interface Violation {
  readonly pointer: string;
  readonly code: string;
  readonly message: string;
}

export interface AmendedValues {
  readonly direction?: AttendanceDirection | undefined;
  readonly occurredAt?: Date | undefined;
}

export interface Place {
  readonly day: Date;
  readonly timezone: string;
  readonly now: Date;
}

/** `putsSomething`: a void, and a refusal, put nothing in the day. */
export function checkValues(
  { direction, occurredAt }: AmendedValues,
  putsSomething: boolean,
  { day, timezone, now }: Place,
): Violation | null {
  const problem = (field: string, message: string): Violation => ({
    pointer: `/${field}`,
    code: 'amendment',
    message,
  });
  if (!putsSomething)
    return direction === undefined && occurredAt === undefined
      ? null
      : problem('direction', 'nothing takes the place of this entry');
  if (direction === undefined) return problem('direction', 'direction is required');
  if (occurredAt === undefined) return problem('occurred_at', 'occurred_at is required');
  if (occurredAt > now) return problem('occurred_at', 'occurred_at must not be in the future');
  if (!isWithin(day, timezone, occurredAt))
    return problem('occurred_at', 'occurred_at must be on this day');
  return null;
}

export const checkReason = (reason: string): Violation | null =>
  reason.trim() === ''
    ? { pointer: '/reason', code: 'amendment', message: 'reason must not be blank' }
    : null;

export const checkEntry = (kind: string, entryId: string | undefined): Violation | null =>
  (kind === 'ADD') === (entryId === undefined)
    ? null
    : {
        pointer: '/entry_id',
        code: 'amendment',
        message: 'name an entry to correct or void one, and none to add one',
      };
