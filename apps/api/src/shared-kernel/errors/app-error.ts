/**
 * The one exception type that carries a catalog code (API Contract §4).
 *
 * Use cases and guards throw `AppError`; the global filter is the only place
 * that turns it into HTTP. The code is typed against `@kf/contracts`' catalog,
 * so a code that is not in `errors.ts` does not compile.
 *
 * DUAL-STATUS CODES. `errors.ts` deliberately leaves nine codes with two
 * statuses (`402/422`, `415/422`, `502/503` — DISC-016) for the endpoint to
 * settle, because only the endpoint knows which one applies. So an `AppError`
 * for one of those codes MUST name its status; for every other code the status
 * comes from the catalog and cannot be overridden into disagreement with it.
 */
import { ERRORS, type components, type ErrorCode } from '@kf/contracts';

export interface ProblemItem {
  /** JSON Pointer to the offending field, e.g. `/guardian/phone`. */
  readonly pointer: string;
  readonly code: string;
  readonly message: string;
}

/** With ATTENDANCE_SEQUENCE_CONFLICT: the entry in the way. */
export type ProblemConflict = components['schemas']['AttendanceConflict'];

export interface AppErrorOptions {
  /** Required for dual-status codes, and must be one of the two. Ignored otherwise. */
  readonly status?: number;
  /** Client-safe detail. Never internals, never PII, never a stack. */
  readonly detail?: string;
  readonly errors?: readonly ProblemItem[];
  readonly conflict?: ProblemConflict | undefined;
  readonly cause?: unknown;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly detail: string | undefined;
  readonly errors: readonly ProblemItem[] | undefined;
  readonly conflict: ProblemConflict | undefined;

  constructor(code: ErrorCode, options: AppErrorOptions = {}) {
    super(code, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.status = resolveStatus(code, options.status);
    this.detail = options.detail;
    this.errors = options.errors;
    this.conflict = options.conflict;
  }
}

/** The status a code returns. Throws on a programming error, not a request error. */
export function resolveStatus(code: ErrorCode, requested?: number): number {
  const catalog = ERRORS[code].status;
  if (typeof catalog === 'number') return catalog;
  if (requested === undefined || !catalog.includes(requested)) {
    throw new TypeError(
      `${code} has two statuses in the catalog (${catalog.join('/')}); the endpoint must choose one`,
    );
  }
  return requested;
}
