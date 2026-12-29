/** When a family is reminded of an overdue invoice (KF-S6-BILL-009). */

/** After an outage of the worker a reminder still goes out, but not weeks later. */
const LATE_BY = 2;

/**
 * The day of the sequence whose reminder is due now, or null. Of two that are due, only the
 * later one: nobody gets the same reminder twice in an hour.
 */
export function reminderFor(daysOverdue: number, sequence: readonly number[]): number | null {
  const reached = sequence.filter((day) => day <= daysOverdue);
  if (reached.length === 0) return null;
  const last = Math.max(...reached);
  return daysOverdue - last <= LATE_BY ? last : null;
}
