/**
 * Password policy (RBAC §1.1, SAD §5.1): at least 10 characters, not on a breach
 * list, no composition rules and no forced rotation (NIST 800-63B).
 */
export const PASSWORD_MIN_LENGTH = 10;
/** A ceiling only so that a request cannot make us hash megabytes. */
export const PASSWORD_MAX_LENGTH = 256;

/** Stable codes the client shows a message for (`errors[].code`). */
export type PasswordViolation = 'PASSWORD_TOO_SHORT' | 'PASSWORD_TOO_LONG' | 'PASSWORD_BREACHED';

/** True when the password, lower-cased, is known to be in circulation. */
export type BreachList = (candidate: string) => boolean;

/** Digits and punctuation people add to a common word to satisfy a rule. */
const SHORT_SUFFIX = /[\d\W_]{1,6}$/;

export function checkPassword(password: string, breached: BreachList): PasswordViolation | null {
  // Code points, not UTF-16 units: an Arabic or emoji password counts as typed.
  const length = [...password].length;
  if (length < PASSWORD_MIN_LENGTH) return 'PASSWORD_TOO_SHORT';
  if (length > PASSWORD_MAX_LENGTH) return 'PASSWORD_TOO_LONG';

  const lower = password.toLowerCase();
  if (breached(lower) || breached(lower.replace(SHORT_SUFFIX, ''))) return 'PASSWORD_BREACHED';
  return null;
}
