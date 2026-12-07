/**
 * Global validation (KF-S0-API-001 requirement 5; Sprint 0 Guide §4).
 *
 * `whitelist` strips properties no DTO declares; `transform` hands handlers DTO
 * instances. Failures become `422 VALIDATION_FAILED` with `errors[]` — one item
 * per violated constraint, pointer in JSON Pointer form (API Contract §4) —
 * instead of Nest's default 400 with an array of English strings.
 *
 * PARITY WITH @kf/contracts ZOD. The zod schemas in `@kf/contracts/schemas`
 * are the shared source the web forms use; class-validator DTOs here mirror
 * them. The rule (Sprint 0 Guide §6) is that a parity test per DTO asserts zod
 * ⊆ class-validator, and it is added WITH each DTO — there are no request DTOs
 * in Sprint 0, so there is nothing to compare yet.
 */
import { ValidationPipe, type ValidationError } from '@nestjs/common';

import { AppError, type ProblemItem } from '../errors/app-error.ts';

/** `a.b` → `/a/b`, escaping per RFC 6901. */
const pointer = (segments: readonly string[]): string =>
  `/${segments.map((s) => s.replace(/~/g, '~0').replace(/\//g, '~1')).join('/')}`;

export function flattenValidationErrors(
  errors: readonly ValidationError[],
  parents: string[] = [],
): ProblemItem[] {
  return errors.flatMap((error) => {
    const path = [...parents, error.property];
    const own = Object.entries(error.constraints ?? {}).map(([code, message]) => ({
      pointer: pointer(path),
      code,
      message,
    }));
    return [...own, ...flattenValidationErrors(error.children ?? [], path)];
  });
}

export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    transform: true,
    // Never echo the rejected value or the DTO class back to the client.
    validationError: { target: false, value: false },
    exceptionFactory: (errors) =>
      new AppError('VALIDATION_FAILED', { errors: flattenValidationErrors(errors) }),
  });
}
