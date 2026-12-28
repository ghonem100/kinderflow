/**
 * Dead-letter landing (KF-S0-API-002 acceptance criterion 1; SAD §10.2).
 *
 * `withDeadLetter` wraps a processor. When the processor throws on the job's
 * LAST attempt (or throws a non-retryable error on any attempt), a copy of the
 * job — payload, error, stack, attempt count — is added to `{queue}-dlq`
 * BEFORE the error is rethrown to BullMQ.
 *
 * Why inside the processor and not on the worker's `failed` event: the event
 * fires after BullMQ has already marked the job failed, so a worker that dies
 * between the two loses the DLQ entry for good. Inside the processor the job
 * still holds its lock; if the process dies after the DLQ add, the job is
 * redelivered and the add repeats under the same deterministic job id, which
 * BullMQ ignores as a duplicate. At-least-once into the DLQ, never zero.
 *
 * The `failed` listener (`deadLetterOnExhaustedStall`) covers the one path the
 * processor never sees: a job that stalls more than `maxStalledCount` times is
 * failed by BullMQ's stalled-job sweep without running the processor again.
 */
import { UnrecoverableError, type Job, type Queue } from 'bullmq';

import { isFinalAttempt, isNonRetryable } from './queue-policy.ts';

/** What a DLQ job's `data` holds. Enough to triage and to replay. */
export interface DeadLetterEntry<D = unknown> {
  readonly sourceQueue: string;
  readonly sourceJobId: string;
  readonly jobName: string;
  readonly data: D;
  /** Attempts made, including the one that failed. */
  readonly attemptsMade: number;
  readonly maxAttempts: number;
  readonly error: {
    readonly name: string;
    readonly code?: string;
    readonly message: string;
    readonly stack?: string;
  };
  readonly nonRetryable: boolean;
  readonly reason: 'attempts-exhausted' | 'non-retryable' | 'stalled';
  readonly failedAt: string;
  /** Present when the payload carried one (ADR-010): the DLQ stays tenant-attributable. */
  readonly tenantId?: string;
}

type AnyJob = Pick<Job, 'id' | 'name' | 'data' | 'attemptsMade' | 'opts' | 'queueName'>;

/**
 * Deterministic DLQ job id. BullMQ rejects ':' in custom ids, and scheduler
 * job ids contain it (`repeat:…`), so it is replaced.
 */
export function deadLetterJobId(sourceQueue: string, sourceJobId: string | undefined): string {
  return `${sourceQueue}__${String(sourceJobId ?? 'unknown')}`.replace(/:/g, '_');
}

export function buildDeadLetterEntry(
  job: AnyJob,
  err: unknown,
  reason: DeadLetterEntry['reason'],
  attemptsMade: number,
  now: Date = new Date(),
): DeadLetterEntry {
  const e = err instanceof Error ? err : new Error(String(err));
  const code = (e as { code?: unknown }).code;
  const tenantId = (job.data as { tenantId?: unknown } | undefined)?.tenantId;
  return {
    sourceQueue: job.queueName,
    sourceJobId: String(job.id),
    jobName: job.name,
    data: job.data,
    attemptsMade,
    maxAttempts: job.opts.attempts ?? 1,
    error: {
      name: e.name,
      ...(typeof code === 'string' ? { code } : {}),
      message: e.message,
      ...(e.stack ? { stack: e.stack } : {}),
    },
    nonRetryable: isNonRetryable(err),
    reason,
    failedAt: now.toISOString(),
    ...(typeof tenantId === 'string' ? { tenantId } : {}),
  };
}

async function land(dlq: Queue, entry: DeadLetterEntry): Promise<void> {
  await dlq.add(entry.jobName, entry, {
    jobId: deadLetterJobId(entry.sourceQueue, entry.sourceJobId),
    // DLQ entries wait for triage; they are never retried or auto-removed.
    attempts: 1,
    removeOnComplete: false,
    removeOnFail: false,
  });
}

export type Processor<J, R> = (job: J) => Promise<R>;
/** Returns the payload without what must not be kept. */
export type Redact = (data: unknown) => unknown;
const keepAll: Redact = (data) => data;

/** Wraps a processor so its terminal failures land in `dlq`. */
export function withDeadLetter<J extends AnyJob, R>(
  dlq: Queue,
  processor: Processor<J, R>,
  redact: Redact = keepAll,
): Processor<J, R> {
  return async (job: J): Promise<R> => {
    try {
      return await processor(job);
    } catch (err) {
      if (isFinalAttempt(job, err)) {
        const nonRetryable = isNonRetryable(err);
        await land(dlq, {
          ...buildDeadLetterEntry(
            job,
            err,
            nonRetryable ? 'non-retryable' : 'attempts-exhausted',
            job.attemptsMade + 1,
          ),
          data: redact(job.data),
        });
        // BullMQ only skips remaining attempts for an UnrecoverableError.
        if (nonRetryable && !(err instanceof Error && err.name === 'UnrecoverableError')) {
          const e = err as Error & { code?: string };
          throw new UnrecoverableError(`${e.code ?? e.name}: ${e.message}`);
        }
      }
      throw err;
    }
  };
}

/**
 * `failed`-event fallback for jobs failed by the stalled sweep. Returns the
 * listener to attach with `worker.on('failed', …)`. Idempotent with the
 * processor path: same DLQ job id, so a job is never dead-lettered twice.
 */
export function deadLetterOnExhaustedStall(
  dlq: Queue,
  onError: (err: unknown) => void,
  redact: Redact = keepAll,
): (job: AnyJob | undefined, err: Error) => void {
  return (job, err) => {
    if (!job) return;
    // The processor path already handled every failure it threw; a stall
    // failure is the one BullMQ raises itself, with this message.
    if (!/stalled more than allowable limit/i.test(err.message)) return;
    land(dlq, {
      ...buildDeadLetterEntry(job, err, 'stalled', job.attemptsMade),
      data: redact(job.data),
    }).catch(onError);
  };
}
