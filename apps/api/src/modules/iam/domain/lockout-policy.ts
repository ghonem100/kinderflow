/**
 * Progressive lockout (RBAC §1.1). The fifth failure in a row locks sign-in for 5
 * minutes, and each failure after that for twice as long, up to an hour. A
 * successful sign-in, or a day without a failure, starts over.
 */
const MINUTE = 60;

export const FAILURES_BEFORE_LOCK = 5;
export const FAILURE_MEMORY_SECONDS = 24 * 60 * MINUTE;

/** 0 when this many failures do not lock. */
export function lockSeconds(failures: number): number {
  if (failures < FAILURES_BEFORE_LOCK) return 0;
  return Math.min(5 * 2 ** (failures - FAILURES_BEFORE_LOCK), 60) * MINUTE;
}
