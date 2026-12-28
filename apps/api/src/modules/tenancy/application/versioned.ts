/** Shared steps of a versioned update (API Contract §1, "Concurrency"). */
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Violation } from '../domain/rules.ts';

export function requireVersion(current: { readonly version: number }, sent: number): void {
  if (current.version !== sent) throw new AppError('VERSION_CONFLICT');
}

/** The row changed between reading it and writing it. */
export function requireWritten(count: number): void {
  if (count !== 1) throw new AppError('VERSION_CONFLICT');
}

export function requireValid(violation: Violation | null): void {
  if (violation) throw new AppError('VALIDATION_FAILED', { errors: [violation] });
}

/** The entries that are present. Prisma would skip `undefined` too, but an empty change must be seen. */
export function present<T extends object>(changes: T): Present<T> {
  return Object.fromEntries(
    Object.entries(changes).filter(([, value]) => value !== undefined),
  ) as Present<T>;
}

type Present<T> = { [K in keyof T]?: Exclude<T[K], undefined> };
