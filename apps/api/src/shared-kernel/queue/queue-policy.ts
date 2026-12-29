/**
 * Queue execution policy (KF-S0-API-002; SAD §10.2, ADR-004).
 *
 *   · Retries — exponential backoff with jitter, 5 attempts by default.
 *   · Non-retryable error classes fail fast (one attempt, straight to the DLQ).
 *   · Dead letter — one DLQ per queue, named `{queue}-dlq`. BullMQ has no native
 *     DLQ; the "failed" set is a retention bucket, not a triage queue, and is
 *     trimmed by `removeOnFail`. The DLQ is an ordinary queue that NO worker
 *     consumes, so its entries wait for triage/replay (Platform Admin, later).
 *
 * Pure values and functions only, so the policy is unit-testable without Redis.
 */
import type { JobsOptions } from 'bullmq';

import type { AppConfig } from '../config/config.schema.ts';

/** SAD §10.2. What goes out through a provider has its own, `toProviderOptions`. */
export const DEFAULT_ATTEMPTS = 5;
export const PROVIDER_ATTEMPTS = 8;

/** ± fraction of each backoff delay that is randomised, so retries do not stampede. */
export const BACKOFF_JITTER = 0.5;

export const DLQ_SUFFIX = '-dlq';

export function deadLetterQueueName(queueName: string): string {
  if (queueName.endsWith(DLQ_SUFFIX)) {
    throw new Error(`"${queueName}" is already a dead-letter queue; DLQs do not chain`);
  }
  return `${queueName}${DLQ_SUFFIX}`;
}

/** Default options for every job added through `QueueRegistry`. */
export function defaultJobOptions(config: Pick<AppConfig, 'queue'>): JobsOptions {
  return {
    attempts: DEFAULT_ATTEMPTS,
    backoff: { type: 'exponential', delay: config.queue.backoffMs, jitter: BACKOFF_JITTER },
    // Completed jobs are diagnostics, not records (business truth lives in PG).
    removeOnComplete: { age: 24 * 3600, count: 1_000 },
    // The DLQ holds the triage copy, so the failed set only needs a short tail.
    removeOnFail: { age: 7 * 24 * 3600, count: 5_000 },
  };
}

/** For what has to survive an outage of a provider: with a base of 1 s, about ten minutes. */
export function toProviderOptions(config: Pick<AppConfig, 'queue'>): JobsOptions {
  return {
    attempts: PROVIDER_ATTEMPTS,
    backoff: {
      type: 'exponential',
      delay: config.queue.backoffMs * 5,
      jitter: BACKOFF_JITTER,
    },
  };
}

/**
 * Error codes that no amount of retrying can fix. A job failing with one of
 * these is dead-lettered on its first attempt.
 *
 *   JOB_TENANT_MISSING       the payload has no tenant; it never will (ADR-010)
 *   TENANT_CONTEXT_MISSING   code touched a tenant model outside withTenant
 *   TENANT_MISMATCH          the job tried to cross tenants
 *   JOB_NON_RETRYABLE        explicit opt-out, see `NonRetryableJobError`
 */
export const NON_RETRYABLE_CODES: ReadonlySet<string> = new Set([
  'JOB_TENANT_MISSING',
  'TENANT_CONTEXT_MISSING',
  'TENANT_MISMATCH',
  'JOB_NON_RETRYABLE',
]);

/** Throw this from a processor to fail the job permanently. */
export class NonRetryableJobError extends Error {
  readonly code = 'JOB_NON_RETRYABLE';
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'NonRetryableJobError';
  }
}

export function isNonRetryable(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  // BullMQ's own UnrecoverableError is matched by name: comparing classes
  // would break if two copies of bullmq were ever installed.
  if (err.name === 'UnrecoverableError') return true;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' && NON_RETRYABLE_CODES.has(code);
}

/**
 * Whether the attempt that just failed is the job's last. `attemptsMade` is
 * the count of attempts finished BEFORE this one, read inside the processor.
 */
export function isFinalAttempt(
  job: { attemptsMade: number; opts: { attempts?: number } },
  err: unknown,
): boolean {
  if (isNonRetryable(err)) return true;
  return job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
}
