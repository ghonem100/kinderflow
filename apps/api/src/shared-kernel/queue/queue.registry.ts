/**
 * BullMQ wiring (KF-S0-API-002; Blueprint §3 "BullMQ workers", ADR-004/005).
 *
 * `QueueRegistry` is the only place a `Queue` or `Worker` is constructed, so
 * every one of them gets the same connection rules, key prefix, retry policy
 * and dead-letter handling — a module author registers a processor and gets
 * SAD §10.2 for free.
 *
 * CONNECTIONS. BullMQ 6 under native ESM needs explicitly constructed ioredis
 * clients (ADR-010 finding 2). These are NOT the shared `REDIS` client from
 * `redis.module.ts`, and cannot be: that client fails fast while disconnected
 * (`enableOfflineQueue: false`, `maxRetriesPerRequest: 1`) so readiness flips
 * at once, whereas a worker's blocking connection must wait out a Redis blip
 * (`maxRetriesPerRequest: null`, which BullMQ requires of workers). Same
 * server, same URL, different failure semantics, so separate clients. The
 * registry owns them and closes them; BullMQ leaves caller-owned clients open.
 *
 * KEYS. Every BullMQ key lives under `KF_QUEUE_PREFIX` (default `kf:q`), so
 * queue keys never collide with `kf:{namespace}:…` app keys (redis-keys.ts).
 *
 * SHUTDOWN. `drain()` stops fetching and waits for in-flight jobs, up to the
 * configured ceiling; anything still running past it is abandoned to the
 * stalled-job sweep and redelivered, never dropped. worker.ts calls `drain()`
 * BEFORE closing the Nest context, so Prisma is still connected while jobs
 * finish.
 */
import { hostname } from 'node:os';
import process from 'node:process';

import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker, type Job, type JobsOptions } from 'bullmq';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import { APP_CONFIG, type AppConfig } from '../config/config.schema.ts';
import {
  deadLetterOnExhaustedStall,
  withDeadLetter,
  type Processor,
  type Redact,
} from './dead-letter.ts';
import { deadLetterQueueName, defaultJobOptions, toProviderOptions } from './queue-policy.ts';

export interface RegisterWorkerOptions {
  /** Overrides `KF_WORKER_CONCURRENCY` for this queue. */
  concurrency?: number;
  /** Jobs started a second, over all worker processes: what a provider allows. */
  perSecond?: number;
  /** Removes secrets from the payload before a failed job is kept in the DLQ. */
  redact?: (data: never) => unknown;
}

@Injectable()
export class QueueRegistry implements OnModuleDestroy {
  /** Identifies this process in `job.processedBy` and in logs. */
  readonly workerName = `${hostname()}:${process.pid}`;

  private producer: Redis | undefined;
  private readonly clients: Redis[] = [];
  private readonly queues = new Map<string, Queue>();
  private readonly workers: Worker[] = [];
  private lastErrorLog = 0;
  private drained: Promise<void> | undefined;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext('Queue');
  }

  /** A new ioredis client with BullMQ's required settings. */
  private connect(): Redis {
    const client = new Redis(this.config.redis.url, {
      maxRetriesPerRequest: null,
      retryStrategy: (attempt) => Math.min(attempt * 200, 2_000),
    });
    client.on('error', (err: Error & { code?: string }) => {
      // Logged WITHOUT the URL (it may hold a password); one line per 10 s.
      const now = Date.now();
      if (now - this.lastErrorLog < 10_000) return;
      this.lastErrorLog = now;
      this.logger.warn({ code: err.code }, 'queue redis connection error');
    });
    this.clients.push(client);
    return client;
  }

  /** The shared non-blocking connection (producers, schedulers, heartbeat key). */
  connection(): Redis {
    this.producer ??= this.connect();
    return this.producer;
  }

  /** The producer handle for `name`, created on first use. */
  queue<D = unknown>(name: string): Queue<D> {
    let queue = this.queues.get(name);
    if (!queue) {
      queue = new Queue(name, {
        connection: this.connection(),
        prefix: this.config.queue.prefix,
        defaultJobOptions: defaultJobOptions(this.config),
      });
      queue.on('error', (err) => this.logger.warn({ queue: name, err }, 'queue error'));
      this.queues.set(name, queue);
    }
    return queue as Queue<D>;
  }

  /** Job options for what goes out through a provider. */
  toProvider(): JobsOptions {
    return toProviderOptions(this.config);
  }

  deadLetterQueue(name: string): Queue {
    return this.queue(deadLetterQueueName(name));
  }

  /**
   * Starts consuming `name`. The processor is wrapped with dead-letter landing;
   * pass a tenant job through `tenantProcessor` first (ADR-010).
   */
  registerWorker<D, R>(
    name: string,
    processor: Processor<Job<D, R>, R>,
    options: RegisterWorkerOptions = {},
  ): Worker<D, R> {
    const dlq = this.deadLetterQueue(name);
    const redact = options.redact as Redact | undefined;
    const worker = new Worker<D, R>(name, withDeadLetter(dlq, processor, redact), {
      connection: this.connect(),
      prefix: this.config.queue.prefix,
      name: this.workerName,
      concurrency: options.concurrency ?? this.config.worker.concurrency,
      ...(options.perSecond && { limiter: { max: options.perSecond, duration: 1_000 } }),
      lockDuration: this.config.worker.lockDurationMs,
      stalledInterval: this.config.worker.stalledIntervalMs,
      maxStalledCount: 1,
    });

    worker.on('failed', (job, err) => {
      // No payload in the log: job data may carry PII. The DLQ holds it.
      // With `finishedOn` it was the last attempt, and the job waits in the dead letters.
      const dead = job?.finishedOn !== undefined;
      this.logger[dead ? 'error' : 'warn'](
        {
          queue: name,
          dead,
          jobId: job?.id,
          jobName: job?.name,
          attemptsMade: job?.attemptsMade,
          maxAttempts: job?.opts.attempts,
          errName: err.name,
          errCode: (err as { code?: string }).code,
        },
        'job failed',
      );
    });
    worker.on(
      'failed',
      deadLetterOnExhaustedStall(
        dlq,
        (err) => this.logger.error({ queue: name, err }, 'could not dead-letter a stalled job'),
        redact,
      ),
    );
    worker.on('stalled', (jobId) =>
      this.logger.warn({ queue: name, jobId }, 'job stalled; redelivering'),
    );
    worker.on('error', (err) => this.logger.warn({ queue: name, err }, 'worker error'));

    this.workers.push(worker as Worker);
    return worker;
  }

  /**
   * Graceful stop: no new jobs, wait for in-flight ones up to the ceiling.
   * Idempotent; returns the same promise on repeat calls.
   */
  drain(): Promise<void> {
    this.drained ??= (async () => {
      const ceiling = this.config.worker.shutdownTimeoutMs;
      let timer: NodeJS.Timeout | undefined;
      const timedOut = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), ceiling);
      });
      const closed = Promise.all(this.workers.map((w) => w.close())).then(() => 'closed' as const);
      const outcome = await Promise.race([closed, timedOut]);
      clearTimeout(timer);
      if (outcome === 'timeout') {
        this.logger.warn(
          { ceilingMs: ceiling },
          'drain ceiling reached; in-flight jobs will be redelivered after their lock lapses',
        );
        await Promise.all(this.workers.map((w) => w.close(true)));
      }
    })();
    return this.drained;
  }

  async onModuleDestroy(): Promise<void> {
    await this.drain();
    await Promise.all([...this.queues.values()].map((q) => q.close()));
    await Promise.all(this.clients.map((c) => c.quit().catch(() => c.disconnect())));
  }
}
