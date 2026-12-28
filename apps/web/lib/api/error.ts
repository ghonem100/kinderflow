import { ERRORS, isErrorCode, type ErrorCode, type ProblemDetails } from '@kf/contracts';
import { TracedError } from '../trace';

/**
 * A failed call, thrown so that TanStack Query and error boundaries see it.
 *
 * `code` is null when no problem document came back: the network failed, or
 * something in front of the API answered. The trace id is then the request id
 * this client sent, which is still what support needs to search the logs.
 */
export class ApiError extends TracedError {
  readonly status: number | null;
  readonly code: ErrorCode | null;
  readonly problem: ProblemDetails | null;

  constructor(
    init: { status: number | null; problem: ProblemDetails | null; requestId: string },
    options?: ErrorOptions,
  ) {
    const { status, problem, requestId } = init;
    super(
      problem?.title ?? 'The API could not be reached',
      problem?.trace_id ?? requestId,
      options,
    );
    this.name = 'ApiError';
    this.status = status;
    this.problem = problem;
    // A newer server may send a code this build does not know.
    this.code = problem && isErrorCode(problem.code) ? problem.code : null;
  }
}

export type ErrorMessageKey =
  `errors.${Lowercase<ErrorCode>}` | 'errors.offline' | 'errors.unknown';

/** Maps any thrown value to a key in the `@kf/i18n` catalogs. */
export function errorMessageKey(error: unknown): ErrorMessageKey {
  if (!(error instanceof ApiError)) return 'errors.unknown';
  if (error.code) return ERRORS[error.code].i18nKey as ErrorMessageKey;
  return error.status === null ? 'errors.offline' : 'errors.unknown';
}
