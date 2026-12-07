/**
 * `system-heartbeat` — the demo queue that proves the async substrate end to
 * end before any real queue depends on it (KF-S0-API-002; Sprint 0 Guide §4).
 *
 * Job names on this queue:
 *
 *   heartbeat           Repeatable (job scheduler, every KF_HEARTBEAT_EVERY_MS).
 *                       Writes `kf:system:heartbeat` so "are workers alive?" is
 *                       one GET. Optional `holdMs` keeps the job active for a
 *                       while — how the tests observe drain-on-SIGTERM and
 *                       redelivery-after-SIGKILL against the real worker.
 *   deliberate-failure  Always throws a retryable error: proves retry/backoff
 *                       and DLQ landing with the error recorded (AC1).
 *   tenant-probe        Runs under `tenantProcessor` with a STUB tenant and
 *                       reports the tenant seen by AsyncLocalStorage and by
 *                       PostgreSQL (`app.tenant_id`), proving the worker sets
 *                       context exactly like HTTP (ADR-010). No tenantId →
 *                       MissingJobTenantError → DLQ on the first attempt.
 *
 * Only `worker.ts` imports this module; the HTTP process never consumes jobs.
 */
import { Inject, Injectable, Module, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';

import { APP_CONFIG, type AppConfig } from '../config/config.schema.ts';
import { PrismaService } from '../database/prisma.service.ts';
import { systemKey } from '../redis/redis-keys.ts';
import { getTenantId, getTenantStore } from '../tenancy/tenant-context.ts';
import { tenantProcessor, type TenantJobData } from '../tenancy/worker-tenancy.ts';
import { NonRetryableJobError } from './queue-policy.ts';
import { QueueRegistry } from './queue.registry.ts';

export const SYSTEM_HEARTBEAT_QUEUE = 'system-heartbeat';
export const HEARTBEAT_SCHEDULER_ID = 'system-heartbeat';
export const HEARTBEAT_KEY = systemKey('system', 'heartbeat');

/** Upper bound on `holdMs`, so a stray payload cannot park a worker slot. */
export const MAX_HOLD_MS = 60_000;

export interface HeartbeatData {
  holdMs?: number;
}

export interface HeartbeatResult {
  at: string;
  worker: string;
  heldMs: number;
}

export interface TenantProbeResult {
  contextTenant: string | undefined;
  databaseTenant: string | null;
  origin: string | undefined;
}

/** Retryable on purpose: the point is to watch it retry, then dead-letter. */
export class DeliberateFailureError extends Error {
  readonly code = 'DELIBERATE_FAILURE';
  constructor(attempt: number) {
    super(`deliberate failure (attempt ${attempt})`);
    this.name = 'DeliberateFailureError';
  }
}

type SystemJob = Job<HeartbeatData | TenantJobData | Record<string, never>, unknown>;

@Injectable()
export class SystemHeartbeat implements OnApplicationBootstrap {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly queues: QueueRegistry,
    private readonly prisma: PrismaService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext('SystemHeartbeat');
  }

  async onApplicationBootstrap(): Promise<void> {
    // The handler takes no job: everything it reports comes from the context
    // `tenantProcessor` established, which is exactly what is under test.
    const tenantProbe = tenantProcessor(this.prisma.base, () => this.tenantProbe());

    this.queues.registerWorker(SYSTEM_HEARTBEAT_QUEUE, async (job: SystemJob) => {
      switch (job.name) {
        case 'heartbeat':
          return this.heartbeat(job as Job<HeartbeatData>);
        case 'deliberate-failure':
          throw new DeliberateFailureError(job.attemptsMade + 1);
        case 'tenant-probe':
          return tenantProbe(job as Job<TenantJobData> & { name: string; data: TenantJobData });
        default:
          throw new NonRetryableJobError(`unknown job name "${job.name}"`);
      }
    });

    // Idempotent: re-running on every boot updates the one scheduler in place.
    await this.queues
      .queue(SYSTEM_HEARTBEAT_QUEUE)
      .upsertJobScheduler(
        HEARTBEAT_SCHEDULER_ID,
        { every: this.config.queue.heartbeatEveryMs },
        { name: 'heartbeat', data: {}, opts: { attempts: 1 } },
      );
    this.logger.info(
      { queue: SYSTEM_HEARTBEAT_QUEUE, everyMs: this.config.queue.heartbeatEveryMs },
      'heartbeat scheduled',
    );
  }

  private async heartbeat(job: Job<HeartbeatData>): Promise<HeartbeatResult> {
    const heldMs = Math.min(Math.max(Number(job.data?.holdMs) || 0, 0), MAX_HOLD_MS);
    if (heldMs > 0) await new Promise((resolve) => setTimeout(resolve, heldMs));
    const result = { at: new Date().toISOString(), worker: this.queues.workerName, heldMs };
    const ttlSeconds = Math.max(3 * Math.ceil(this.config.queue.heartbeatEveryMs / 1_000), 10);
    await this.queues.connection().set(HEARTBEAT_KEY, JSON.stringify(result), 'EX', ttlSeconds);
    return result;
  }

  private async tenantProbe(): Promise<TenantProbeResult> {
    const store = getTenantStore();
    const tx = store?.tx as
      { $queryRaw: (q: TemplateStringsArray) => Promise<Array<{ t: string | null }>> } | undefined;
    const rows = tx ? await tx.$queryRaw`SELECT current_setting('app.tenant_id', true) AS t` : [];
    return {
      contextTenant: getTenantId(),
      databaseTenant: rows[0]?.t ?? null,
      origin: store?.origin,
    };
  }
}

@Module({ providers: [SystemHeartbeat] })
export class SystemHeartbeatModule {}
