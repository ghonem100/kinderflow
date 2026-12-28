/**
 * RFC 7807 body builder (API Contract §4; `@kf/contracts` `ProblemDetails`).
 *
 * The shape is `{type, title, status, code, detail?, errors?, conflict?,
 * trace_id}` and
 * nothing else — the contract schema is `additionalProperties: false`, so a
 * stray `stack` or `message` would be a contract violation as well as a leak.
 */
import { STATUS_CODES } from 'node:http';

import { errorTypeUri, type ErrorCode } from '@kf/contracts';

import type { ProblemConflict, ProblemItem } from './app-error.ts';

export interface ProblemBody {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly code: ErrorCode;
  readonly detail?: string;
  readonly errors?: readonly ProblemItem[];
  readonly conflict?: ProblemConflict;
  readonly trace_id: string;
}

export const PROBLEM_CONTENT_TYPE = 'application/problem+json';

export function problemBody(input: {
  code: ErrorCode;
  status: number;
  traceId: string;
  detail?: string | undefined;
  errors?: readonly ProblemItem[] | undefined;
  conflict?: ProblemConflict | undefined;
}): ProblemBody {
  return {
    type: errorTypeUri(input.code),
    title: STATUS_CODES[input.status] ?? 'Error',
    status: input.status,
    code: input.code,
    ...(input.detail === undefined ? {} : { detail: input.detail }),
    ...(input.errors === undefined || input.errors.length === 0 ? {} : { errors: input.errors }),
    ...(input.conflict === undefined ? {} : { conflict: input.conflict }),
    trace_id: input.traceId,
  };
}
