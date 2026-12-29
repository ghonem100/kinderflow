/** Deletes old notifications each night (KF-S5-NOTIF-003). Worker process only. */
import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import { DAY_MS } from '../../../shared-kernel/time/calendar.ts';

export const NOTIFICATION_CLEANUP_QUEUE = 'notification-cleanup';

@Injectable()
export class NotificationCleanup implements OnApplicationBootstrap {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly queues: QueueRegistry,
    private readonly prisma: PrismaService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(NotificationCleanup.name);
  }

  async onApplicationBootstrap(): Promise<void> {
    this.queues.registerWorker(NOTIFICATION_CLEANUP_QUEUE, () => this.run(), { concurrency: 1 });
    await this.queues
      .queue(NOTIFICATION_CLEANUP_QUEUE)
      .upsertJobScheduler(
        'nightly',
        { pattern: '30 2 * * *', tz: 'UTC' },
        { name: 'nightly', data: {}, opts: { removeOnComplete: true } },
      );
  }

  /** A safety alert stays in the app until it is acknowledged. */
  async run(now = new Date()): Promise<void> {
    const before = new Date(now.getTime() - this.config.notifications.retentionDays * DAY_MS);
    const tenants = await this.prisma.base.$queryRaw<{ id: string }[]>`
      SELECT expired_notification_tenants(${before}::timestamptz) AS id`;
    let deleted = 0;
    for (const { id } of tenants) {
      const { count } = await this.prisma.unitOfWork(id, () =>
        this.prisma.client.notification.deleteMany({
          where: {
            createdAt: { lt: before },
            NOT: { category: 'SAFETY', channel: 'IN_APP', acknowledgedAt: null },
          },
        }),
      );
      deleted += count;
    }
    this.logger.info({ deleted }, 'old notifications deleted');
  }
}
