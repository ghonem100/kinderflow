/**
 * Decides who is told of an event, and how (Domain §2.9; KF-S5-NOTIF-001). The app shows it
 * at once, whatever the providers do. The rest goes out through `NotificationDispatch`.
 */
import { Injectable } from '@nestjs/common';
import type { EmittedEventName, NotificationCategory } from '@kf/contracts';

import type { Prisma } from '../../../generated/prisma/client.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import type { DomainEvent } from '../../../shared-kernel/outbox/domain-events.ts';
import { quietUntil } from '../domain/conversation.ts';
import { isLocked, isOn } from '../domain/notification.ts';
import { NotificationChannels } from './channels.ts';
import { NotificationDispatch } from './notification-dispatch.ts';

@Injectable()
export class Notifier {
  constructor(
    private readonly prisma: PrismaService,
    private readonly channels: NotificationChannels,
    private readonly dispatch: NotificationDispatch,
  ) {}

  /**
   * Inside a unit of work. An event that is handled again notifies nobody twice. Returns what
   * to call after the commit; without that, it goes out a minute later.
   *
   * Quiet hours (BR-18) are for what makes a phone ring, so they hold back everything but the
   * app. SAFETY and SECURITY know neither quiet hours nor what the person chose. Their email
   * is sent by whoever handles the event, because it says what happened.
   */
  async tell(
    category: NotificationCategory,
    { id: eventId, tenantId, type, data }: DomainEvent<EmittedEventName>,
    userIds: readonly (string | null)[],
  ): Promise<() => Promise<void>> {
    const db = this.prisma.client;
    const people = await db.user.findMany({
      where: { id: { in: userIds.filter((id) => id !== null) } },
      select: {
        id: true,
        notificationChoices: { where: { category } },
        pushSubscriptions: { select: { id: true }, take: 1 },
      },
    });
    const branchId = 'branch_id' in data ? data.branch_id : null;
    const sendAt = isLocked(category) ? null : await this.quietUntil(branchId);
    const outside = this.channels.all.map(({ channel }) => channel);
    await db.notification.createMany({
      data: people.flatMap(({ id: userId, notificationChoices, pushSubscriptions }) =>
        (['IN_APP', ...outside] as const)
          .filter((channel) => isOn(category, channel, notificationChoices))
          .filter((channel) => channel !== 'PUSH' || pushSubscriptions.length > 0)
          .filter((channel) => channel !== 'EMAIL' || !isLocked(category))
          .map((channel) => ({
            tenantId,
            userId,
            eventId,
            type,
            category,
            channel,
            // In the app it is there when they open it.
            ...(channel === 'IN_APP' ? { status: 'DELIVERED' as const } : { sendAt }),
            data: data as Prisma.InputJsonValue,
          })),
      ),
      skipDuplicates: true,
    });
    if (sendAt !== null) return () => Promise.resolve();
    const waiting = await db.notification.findMany({
      where: { eventId, status: 'PENDING' },
      select: { id: true, channel: true },
    });
    return () => this.dispatch.enqueue(tenantId, waiting);
  }

  /** On the clock of the branch, or of the nursery when it is about all of it. */
  private async quietUntil(branchId: string | null): Promise<Date | null> {
    const db = this.prisma.client;
    const settings = await db.tenantSettings.findFirst();
    if (settings === null) return null;
    const branch =
      branchId === null
        ? null
        : await db.branch.findFirst({ where: { id: branchId }, select: { timezone: true } });
    return quietUntil({ ...settings, ...branch }, new Date());
  }
}
