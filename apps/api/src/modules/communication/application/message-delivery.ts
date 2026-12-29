/**
 * Announces the messages whose quiet hours are over (BR-18; KF-S5-COMM-003). Worker process.
 * The other side sees them from that moment on by itself. This is for the notification.
 */
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';

export const MESSAGES_QUEUE = 'messages';
const DELIVER = 'deliver-due';
const EVERY_MS = 60_000;
/** In one transaction. */
const AT_ONCE = 200;

@Injectable()
export class MessageDelivery implements OnApplicationBootstrap {
  constructor(
    private readonly queues: QueueRegistry,
    private readonly prisma: PrismaService,
    private readonly outbox: Outbox,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(MessageDelivery.name);
  }

  async onApplicationBootstrap(): Promise<void> {
    this.queues.registerWorker(MESSAGES_QUEUE, () => this.tick());
    await this.queues
      .queue(MESSAGES_QUEUE)
      .upsertJobScheduler(
        DELIVER,
        { every: EVERY_MS },
        { name: DELIVER, data: {}, opts: { removeOnComplete: true } },
      );
  }

  /** The next tick is the retry. */
  private async tick(): Promise<void> {
    await this.deliverDue().catch((err: unknown) =>
      this.logger.error({ err }, 'messages could not be delivered; trying again'),
    );
  }

  /** Safe to run twice, or by two workers. Returns how many it announced. */
  async deliverDue(): Promise<number> {
    const tenants = await this.prisma.base.$queryRaw<{ id: string }[]>`
      SELECT due_message_tenants() AS id`;
    let announced = 0;
    for (const { id } of tenants)
      for (let some = AT_ONCE; some === AT_ONCE; announced += some) some = await this.deliver(id);
    return announced;
  }

  private deliver(tenantId: string): Promise<number> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const db = this.prisma.client;
      const now = new Date();
      const due = await db.message.findMany({
        where: { announcedAt: null, recalledAt: null, deliverAt: { lte: now } },
        include: { conversation: { select: { childId: true, branchId: true } } },
        orderBy: { deliverAt: 'asc' },
        take: AT_ONCE,
      });
      for (const { id, conversationId, conversation } of due) {
        const { count } = await db.message.updateMany({
          where: { id, announcedAt: null, recalledAt: null },
          data: { announcedAt: now },
        });
        if (count === 0) continue;
        await this.outbox.publish('MessageSent', {
          child_id: conversation.childId,
          branch_id: conversation.branchId,
          conversation_id: conversationId,
          message_id: id,
        });
      }
      return due.length;
    });
  }
}
