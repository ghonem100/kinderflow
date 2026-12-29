/** How old an open balance is (KF-S6-PAY-006), in days since the due date. */
import { OVERDUE_BUCKET, type OverdueBucket } from '@kf/contracts';

import { DAY_MS } from '../../../shared-kernel/time/calendar.ts';

/** The first day of each age. The due date itself is not late. */
const FROM: Record<OverdueBucket, number> = {
  not_due: -Infinity,
  days_1_30: 1,
  days_31_60: 31,
  days_61_90: 61,
  days_over_90: 91,
};

/** Zero on the due date, and below it before. */
export const daysSince = (dueDate: Date, today: Date): number =>
  Math.round((today.getTime() - dueDate.getTime()) / DAY_MS);

export const bucketOf = (dueDate: Date, today: Date): OverdueBucket =>
  [...OVERDUE_BUCKET].reverse().find((bucket) => daysSince(dueDate, today) >= FROM[bucket])!;

/** The due dates of a bucket. The first is left out and the last is in it; null is open. */
export function dueIn(
  bucket: OverdueBucket,
  today: Date,
): { readonly after: Date | null; readonly until: Date | null } {
  const next = OVERDUE_BUCKET[OVERDUE_BUCKET.indexOf(bucket) + 1];
  const back = (days: number) => new Date(today.getTime() - days * DAY_MS);
  return {
    after: next === undefined ? null : back(FROM[next]),
    until: bucket === 'not_due' ? null : back(FROM[bucket]),
  };
}
