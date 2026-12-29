/**
 * Makes the monthly partitions of the audit log a year ahead (KF-S7-ANLY-001; Domain Part 7).
 * Worker process. A deploy makes them too, but nobody may count on one. Without a partition
 * nothing is lost: the rows go to the default one, from which they are hard to move.
 */
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { PrismaService } from '../database/prisma.service.ts';
import { QueueRegistry } from '../queue/queue.registry.ts';

export const AUDIT_PARTITIONS_QUEUE = 'audit-partitions';
const EVERY_MS = 24 * 3_600_000;

@Injectable()
export class AuditPartitions implements OnApplicationBootstrap {
  constructor(
    private readonly queues: QueueRegistry,
    private readonly prisma: PrismaService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(AuditPartitions.name);
  }

  async onApplicationBootstrap(): Promise<void> {
    this.queues.registerWorker(AUDIT_PARTITIONS_QUEUE, () => this.prepare());
    await this.queues
      .queue(AUDIT_PARTITIONS_QUEUE)
      .upsertJobScheduler(
        AUDIT_PARTITIONS_QUEUE,
        { every: EVERY_MS },
        { name: 'prepare', data: {}, opts: { removeOnComplete: true } },
      );
  }

  /** This month and the twelve after it. Returns how many were missing. */
  async prepare(now = new Date()): Promise<number> {
    const [row] = await this.prisma.base.$queryRaw<{ made: number }[]>`
      SELECT audit_log_prepare_partitions(${now.toISOString().slice(0, 10)}::date) AS made`;
    const { made } = row!;
    if (made > 0) this.logger.info({ made }, 'partitions of the audit log made ahead');
    return made;
  }
}
