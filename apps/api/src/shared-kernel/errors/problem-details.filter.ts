/**
 * Global exception filter (KF-S0-API-001 requirement 4).
 *
 * EVERY error leaving the API passes through here and leaves as RFC 7807 with a
 * catalog code and the request's `trace_id`. Three inputs, one output:
 *
 *   AppError        → its own code, status, detail and errors[].
 *   HttpException   → mapped by status to the nearest catalog code. Framework
 *                     messages are dropped: Nest's text can echo the request
 *                     path or body-parser internals, and §4's `detail` is meant
 *                     to be a localized, client-safe sentence.
 *   no connection   → SERVICE_UNAVAILABLE, 503 with `Retry-After`: every connection to the
 *                     database is in use, so nothing was done and it can be sent again.
 *   anything else   → INTERNAL_ERROR, 500. Logged with the full error and the
 *                     same trace_id so support can join the two; the response
 *                     carries no message, no stack, no class name.
 *
 * LOCALIZATION. §4 says `detail` is localized via `Accept-Language`. The
 * message catalog is `@kf/i18n` (`KF-S0-FE-004`, still a placeholder), so for
 * now the filter emits `detail` only where the thrower supplied one. The i18n
 * key is already derivable from the code (`errors.<code>`), so wiring it later
 * is a lookup, not a redesign.
 */
import {
  ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  type ExceptionFilter,
} from '@nestjs/common';
import type { ErrorCode } from '@kf/contracts';
import type { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';

import { AppError } from './app-error.ts';
import { PROBLEM_CONTENT_TYPE, problemBody } from './problem-details.ts';
import { traceIdOf } from '../logging/request-id.ts';

/**
 * Status → code for exceptions Nest raises itself (unknown route, malformed
 * JSON, payload too large). Anything else at 4xx falls back to REQUEST_MALFORMED
 * and at 5xx to INTERNAL_ERROR — both of which keep their catalog status, so the
 * response never pairs a code with a status the catalog does not give it.
 */
const HTTP_STATUS_TO_CODE: ReadonlyMap<number, ErrorCode> = new Map<number, ErrorCode>([
  [HttpStatus.BAD_REQUEST, 'REQUEST_MALFORMED'],
  [HttpStatus.UNAUTHORIZED, 'AUTH_REQUIRED'],
  [HttpStatus.FORBIDDEN, 'PERMISSION_DENIED'],
  [HttpStatus.NOT_FOUND, 'RESOURCE_NOT_FOUND'],
  [HttpStatus.CONFLICT, 'DUPLICATE_RESOURCE'],
  [HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION_FAILED'],
  [HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED'],
]);

interface Mapped {
  code: ErrorCode;
  status: number;
  detail?: string | undefined;
  errors?: AppError['errors'];
  conflict?: AppError['conflict'];
  retryAfter?: number;
  unexpected: boolean;
}

const RETRY_AFTER_SECONDS = 5;

/** The words of the pool (pg) and of Prisma when no connection came free in time. */
const NO_CONNECTION = [
  'timeout exceeded when trying to connect',
  'Unable to start a transaction in the given time',
];
const isOverload = (exception: unknown): boolean => {
  const message = (exception as { message?: unknown } | null)?.message;
  return typeof message === 'string' && NO_CONNECTION.some((words) => message.includes(words));
};

export function mapException(exception: unknown): Mapped {
  if (exception instanceof AppError) {
    return {
      code: exception.code,
      status: exception.status,
      detail: exception.detail,
      errors: exception.errors,
      conflict: exception.conflict,
      unexpected: exception.status >= 500 && exception.code === 'INTERNAL_ERROR',
    };
  }
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const known = HTTP_STATUS_TO_CODE.get(status);
    if (known) return { code: known, status, unexpected: false };
    if (status < 500)
      return { code: 'REQUEST_MALFORMED', status: HttpStatus.BAD_REQUEST, unexpected: false };
  }
  if (isOverload(exception))
    return {
      code: 'SERVICE_UNAVAILABLE',
      status: HttpStatus.SERVICE_UNAVAILABLE,
      retryAfter: RETRY_AFTER_SECONDS,
      unexpected: false,
    };
  return { code: 'INTERNAL_ERROR', status: HttpStatus.INTERNAL_SERVER_ERROR, unexpected: true };
}

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  constructor(private readonly logger: PinoLogger) {
    this.logger.setContext(ProblemDetailsFilter.name);
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const traceId = traceIdOf(req);
    const mapped = mapException(exception);

    if (mapped.unexpected) {
      this.logger.error({ err: exception, code: mapped.code }, 'unhandled exception');
    } else if (mapped.status >= 500) {
      this.logger.warn({ code: mapped.code }, 'request failed: dependency unavailable');
    }

    if (res.headersSent) return;
    if (mapped.retryAfter) res.setHeader('Retry-After', mapped.retryAfter);
    res
      .status(mapped.status)
      .type(PROBLEM_CONTENT_TYPE)
      .send(
        JSON.stringify(
          problemBody({
            code: mapped.code,
            status: mapped.status,
            traceId,
            detail: mapped.detail,
            errors: mapped.errors,
            conflict: mapped.conflict,
          }),
        ),
      );
  }
}
