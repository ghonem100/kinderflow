/** What an activity is made of, before anybody looks at the child (KF-S4-ACT-002, -003). */
import {
  ACTIVITY_PAYLOAD_VERSION,
  activityPayloadSchema,
  type ActivityPayload,
  type ActivityType,
} from '@kf/contracts';

import { AppError, type ProblemItem } from '../../../shared-kernel/errors/app-error.ts';
import { DAY_MS, todayIn } from '../../../shared-kernel/time/calendar.ts';
import type { DeviceClock } from '../../../shared-kernel/time/device-clock.ts';

/** Two clocks that agree this well are the same clock. */
export const CLOCK_TOLERANCE_MS = 5 * 60_000;

/** The payload as it is stored. What is wrong in it is reported at its own path. */
export function checkedPayload(type: ActivityType, payload: unknown): ActivityPayload {
  const result = activityPayloadSchema(type, ACTIVITY_PAYLOAD_VERSION[type])!.safeParse(payload);
  if (result.success) return result.data as ActivityPayload;
  throw new AppError('VALIDATION_FAILED', {
    errors: result.error.issues.map(({ path, code, message }) => ({
      pointer: ['/payload', ...path].join('/'),
      code,
      message,
    })),
  });
}

const isNap = (payload: ActivityPayload): payload is ActivityPayload<'NAP'> =>
  'started_at' in payload;

export interface Timed {
  readonly payload: ActivityPayload;
  /** A nap happened when it started. */
  readonly occurredAt: Date;
}

/** Puts the times of a device on our clock. Throws for one that lies ahead. */
export function onOurClock(
  payload: ActivityPayload,
  occurredAt: Date,
  clock: DeviceClock,
  now: Date,
): Timed {
  const read = (at: Date, pointer: string): Date => {
    if (clock.raw(at).getTime() > now.getTime() + CLOCK_TOLERANCE_MS)
      throw invalid({ pointer, code: 'in_future', message: 'must not be in the future' });
    return clock.at(at);
  };
  if (!isNap(payload)) return { payload, occurredAt: read(occurredAt, '/occurred_at') };
  const startedAt = read(new Date(payload.started_at), '/payload/started_at');
  const endedAt = read(new Date(payload.ended_at), '/payload/ended_at');
  return {
    payload: { started_at: startedAt.toISOString(), ended_at: endedAt.toISOString() },
    occurredAt: startedAt,
  };
}

/** The day at the branch that an entry belongs to: today or yesterday. */
export function dayFor({ payload, occurredAt }: Timed, timezone: string, now: Date): Date {
  const date = todayIn(timezone, occurredAt);
  if (todayIn(timezone, now).getTime() - date.getTime() > DAY_MS)
    throw invalid({
      pointer: pointerOfTime(payload),
      code: 'too_old',
      message: 'must be today or yesterday',
    });
  return date;
}

/** Where the time of an entry is written. */
export const pointerOfTime = (payload: ActivityPayload): string =>
  isNap(payload) ? '/payload/started_at' : '/occurred_at';

const invalid = (item: ProblemItem): AppError =>
  new AppError('VALIDATION_FAILED', { errors: [item] });
