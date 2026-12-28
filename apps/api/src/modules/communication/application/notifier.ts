/**
 * Puts notifications in the app (Domain §2.9). Sprint 5 adds the other channels, the list
 * that shows them and the screen for the choices.
 */
import { Injectable } from '@nestjs/common';
import type { EmittedEventName, NotificationCategory } from '@kf/contracts';

import type { Prisma } from '../../../generated/prisma/client.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import type { DomainEvent } from '../../../shared-kernel/outbox/domain-events.ts';

@Injectable()
export class Notifier {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Inside a unit of work. An event that is handled again notifies nobody twice.
   *
   * Quiet hours (BR-18) are for what makes a phone ring, so they hold nothing back here.
   * SAFETY does not ask what the person chose.
   */
  async tell(
    category: NotificationCategory,
    { id: eventId, tenantId, type, data }: DomainEvent<EmittedEventName>,
    userIds: readonly (string | null)[],
  ): Promise<void> {
    const ids = [...new Set(userIds.filter((id) => id !== null))];
    const channel = 'IN_APP';
    const declined =
      category === 'SAFETY'
        ? []
        : await this.prisma.client.notificationPreference.findMany({
            where: { userId: { in: ids }, category, channel, enabled: false },
            select: { userId: true },
          });
    const silent = new Set(declined.map(({ userId }) => userId));
    await this.prisma.client.notification.createMany({
      data: ids
        .filter((userId) => !silent.has(userId))
        .map((userId) => ({
          tenantId,
          userId,
          eventId,
          type,
          category,
          channel,
          // It is there when they open the app.
          status: 'DELIVERED' as const,
          data: data as Prisma.InputJsonValue,
        })),
      skipDuplicates: true,
    });
  }
}
