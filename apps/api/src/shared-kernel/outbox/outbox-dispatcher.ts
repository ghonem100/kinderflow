/**
 * Moves domain events from the outbox to the queue (KF-S2-CHILD-012). Worker process.
 *
 * The rows are locked while they are sent, and a second dispatcher skips them. When a
 * worker dies between the send and the commit, the events are sent again under the same
 * job id, which BullMQ ignores: the queue sees each event once.
 */
import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { APP_CONFIG, type AppConfig } from '../config/config.schema.ts';
import { PrismaService } from '../database/prisma.service.ts';
import { QueueRegistry } from '../queue/queue.registry.ts';
import { getTenantStore } from '../tenancy/tenant-context.ts';
import { DOMAIN_EVENTS_QUEUE, type DomainEvent } from './domain-events.ts';

export const OUTBOX_QUEUE = 'outbox';
/** Sent in one transaction. */
const BATCH = 100;
/** How long the queue remembers a job id, so far longer than a redelivery takes. */
const REMEMBER_SECONDS = 24 * 3600;

type Raw = Pick<PrismaService['base'], '$queryRaw'>;

@Injectable()
export class OutboxDispatcher implements OnApplicationBootstrap {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly queues: QueueRegistry,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext('Outbox');
  }

  async onApplicationBootstrap(): Promise<void> {
    this.queues.registerWorker(OUTBOX_QUEUE, () => this.tick(), { concurrency: 1 });
    await this.queues
      .queue(OUTBOX_QUEUE)
      .upsertJobScheduler(
        OUTBOX_QUEUE,
        { every: this.config.queue.outboxEveryMs },
        { name: 'dispatch', data: {}, opts: { removeOnComplete: true } },
      );
  }

  /** The next tick is the retry, so a failure is logged and not dead-lettered. */
  private async tick(): Promise<void> {
    await this.dispatch().catch((err: unknown) =>
      this.logger.error({ err }, 'domain events could not be sent; trying again'),
    );
  }

  /** Sends everything that waits. Returns how many events that was. */
  async dispatch(): Promise<number> {
    const waiting = await this.prisma.base.$queryRaw<{ tenant_id: string }[]>`
      SELECT outbox_waiting_tenants() AS tenant_id`;
    let sent = 0;
    for (const { tenant_id: tenantId } of waiting) {
      let batch: number;
      do {
        batch = await this.prisma.unitOfWork(tenantId, () => this.send(tenantId));
        sent += batch;
      } while (batch === BATCH);
    }
    return sent;
  }

  private async send(tenantId: string): Promise<number> {
    const tx = getTenantStore()!.tx as unknown as Raw;
    const rows = await tx.$queryRaw<
      { id: string; type: string; version: number; data: object; occurred_at: Date }[]
    >`
      SELECT id, type, version, data, occurred_at FROM outbox_events
       WHERE processed_at IS NULL ORDER BY id LIMIT ${BATCH} FOR UPDATE SKIP LOCKED`;
    if (rows.length === 0) return 0;
    await this.queues.queue(DOMAIN_EVENTS_QUEUE).addBulk(
      rows.map(({ occurred_at, ...row }) => ({
        name: row.type,
        data: { ...row, tenantId, occurred_at: occurred_at.toISOString() } as DomainEvent,
        opts: { jobId: row.id, removeOnComplete: { age: REMEMBER_SECONDS } },
      })),
    );
    await this.prisma.client.outboxEvent.updateMany({
      where: { id: { in: rows.map(({ id }) => id) } },
      data: { processedAt: new Date() },
    });
    return rows.length;
  }
}
