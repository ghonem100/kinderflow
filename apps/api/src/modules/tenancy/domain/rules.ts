/** Tenancy rules that need no database (Domain §2.1; BR-02, BR-03, BR-18). */

/** One broken rule: which field, and why. */
export interface Violation {
  readonly pointer: string;
  readonly code: string;
  readonly message: string;
}

export function checkAgeRange(range: { min: number; max: number }): Violation | null {
  return range.min < range.max
    ? null
    : {
        pointer: '/age_range/max_months',
        code: 'ageRange',
        message: 'max_months must be above min_months',
      };
}

/** Equal times would mean either no quiet hours or a whole quiet day. */
export function checkQuietHours(window: { start: string; end: string }): Violation | null {
  return window.start === window.end
    ? {
        pointer: '/quiet_hours/end',
        code: 'quietHours',
        message: 'end must differ from start',
      }
    : null;
}

/** What a new tenant starts with (Domain §2.1; D7, D8). */
export const DEFAULT_SETTINGS = Object.freeze({
  locale: 'ar-EG',
  timezone: 'Africa/Cairo',
  quietHours: Object.freeze({ start: '20:00', end: '08:00' }),
  billingCycleDay: 1,
  retentionYears: 5,
});
