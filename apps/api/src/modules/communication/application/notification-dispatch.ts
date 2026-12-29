/**
 * Sends what leaves the app (KF-S5-NOTIF-001, -004; SAD §10.1). Worker process only.
 *
 * Each channel has a queue, so that a provider that is down holds up nothing else. A job
 * carries ids alone. The row says what is still to be sent: the job is a wake-up, and the
 * one that comes every minute makes up for any that was lost, and starts what quiet hours
 * held back.
 */
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { NotificationChannel } from '@kf/contracts';
import type { Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { rawSql } from '../../../shared-kernel/database/raw.ts';
import { mailLocale } from '../../../shared-kernel/mail/mailer.ts';
import { isFinalAttempt } from '../../../shared-kernel/queue/queue-policy.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import { inboxOf, isOn } from '../domain/notification.ts';
import { NotificationChannels, type Delivery, type OutsideChannel } from './channels.ts';

export const NOTIFICATIONS_QUEUE = 'notifications';
const SEND_DUE = 'send-due';
const EVERY_MS = 60_000;
const AT_ONCE = 500;

/** Such as `notifications-email`. */
export const queueOf = (channel: NotificationChannel): string =>
  `${NOTIFICATIONS_QUEUE}-${channel.toLowerCase()}`;

interface Waiting {
  readonly id: string;
  readonly channel: NotificationChannel;
}
interface SendJob {
  readonly tenantId: string;
  readonly notificationId: string;
}

@Injectable()
export class NotificationDispatch implements OnApplicationBootstrap {
  constructor(
    private readonly queues: QueueRegistry,
    private readonly prisma: PrismaService,
    private readonly channels: NotificationChannels,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(NotificationDispatch.name);
  }

  async onApplicationBootstrap(): Promise<void> {
    for (const channel of this.channels.all)
      this.queues.registerWorker(
        queueOf(channel.channel),
        (job: Job<SendJob>) => this.attempt(channel, job),
        { perSecond: channel.perSecond },
      );
    this.queues.registerWorker(NOTIFICATIONS_QUEUE, () => this.tick(), { concurrency: 1 });
    await this.queues
      .queue(NOTIFICATIONS_QUEUE)
      .upsertJobScheduler(
        SEND_DUE,
        { every: EVERY_MS },
        { name: SEND_DUE, data: {}, opts: { removeOnComplete: true } },
      );
  }

  /** After the commit. It never fails, because the next minute finds what it missed. */
  async enqueue(tenantId: string, waiting: readonly Waiting[]): Promise<void> {
    try {
      for (const { channel } of this.channels.all) {
        const jobs = waiting
          .filter((it) => it.channel === channel)
          .map(({ id }) => ({
            name: 'send',
            data: { tenantId, notificationId: id },
            // The same id while it is on its way, so it goes out once.
            opts: {
              ...this.queues.toProvider(),
              jobId: `n-${id}`,
              removeOnComplete: true,
              removeOnFail: true,
            },
          }));
        if (jobs.length > 0) await this.queues.queue<SendJob>(queueOf(channel)).addBulk(jobs);
      }
    } catch (err) {
      this.logger.error({ err }, 'notifications could not be queued; trying again');
    }
  }

  private async tick(): Promise<void> {
    await this.sendDue().catch((err: unknown) =>
      this.logger.error({ err }, 'due notifications could not be read; trying again'),
    );
  }

  /** Safe to run twice, or by two workers. */
  async sendDue(): Promise<void> {
    const tenants = await this.prisma.base.$queryRaw<{ id: string }[]>`
      SELECT due_notification_tenants() AS id`;
    for (const { id: tenantId } of tenants) {
      // In SQL so that the partial index `notifications_waiting_idx` is used: Prisma sends the
      // status as a value, which hides it. Not sorted or paged by id either, because then the
      // primary key looks cheaper, and that reads all that was ever sent.
      const due = await this.prisma.unitOfWork(
        tenantId,
        () => rawSql().$queryRaw<Waiting[]>`
          SELECT id, channel::text AS channel FROM notifications
           WHERE status = 'PENDING' AND (send_at IS NULL OR send_at <= now())`,
      );
      for (let i = 0; i < due.length; i += AT_ONCE)
        await this.enqueue(tenantId, due.slice(i, i + AT_ONCE));
    }
  }

  private async attempt(channel: OutsideChannel, job: Job<SendJob>): Promise<void> {
    const { tenantId, notificationId: id } = job.data;
    let delivery: Delivery | null = null;
    try {
      delivery = await this.deliveryOf(tenantId, id);
      if (delivery === null) return;
      const outcome = await channel.send(delivery);
      await this.settle(tenantId, id, outcome === 'SENT' ? 'SENT' : 'FAILED');
      if (outcome === 'UNREACHABLE' && delivery.category === 'SAFETY')
        this.alert(channel, id, delivery);
    } catch (err) {
      if (isFinalAttempt(job, err)) {
        this.alert(channel, id, delivery);
        await this.settle(tenantId, id, 'FAILED').catch((lost: unknown) =>
          this.logger.error({ err: lost, notificationId: id }, 'could not record a failure'),
        );
      }
      throw err;
    }
  }

  /** Null when there is nothing to send any more. */
  private deliveryOf(tenantId: string, id: string): Promise<Delivery | null> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const db = this.prisma.client;
      const row = await db.notification.findFirst({
        where: { id, status: 'PENDING' },
        include: {
          user: {
            include: { notificationChoices: true, roles: { include: { role: true } } },
          },
        },
      });
      if (row === null) return null;
      const { user, category, channel, type } = row;
      const isActive = user.deletedAt === null && ['ACTIVE', 'LOCKED'].includes(user.status);
      // It may have waited for hours, and the person changed their mind meanwhile.
      if (!isActive || !isOn(category, channel, user.notificationChoices)) {
        await db.notification.deleteMany({ where: { id } });
        return null;
      }
      const nursery = await db.organization.findFirstOrThrow({
        where: { id: tenantId },
        select: { nameAr: true, nameEn: true, settings: { select: { locale: true } } },
      });
      return {
        tenantId,
        type,
        category,
        person: {
          id: user.id,
          name: user.fullName,
          email: user.email,
          locale: mailLocale(user.locale ?? nursery.settings?.locale),
        },
        nursery: { ar: nursery.nameAr, en: nursery.nameEn },
        path: inboxOf(user.roles.map(({ role }) => role.code)),
      };
    });
  }

  private settle(tenantId: string, id: string, status: 'SENT' | 'FAILED'): Promise<unknown> {
    return this.prisma.unitOfWork(tenantId, () =>
      this.prisma.client.notification.updateMany({
        where: { id, status: 'PENDING' },
        data: { status },
      }),
    );
  }

  /** Operations are alerted by errors in the log. */
  private alert({ channel }: OutsideChannel, notificationId: string, delivery: Delivery | null) {
    this.logger.error(
      { channel, notificationId, category: delivery?.category },
      delivery?.category === 'SAFETY'
        ? 'a safety alert was not delivered'
        : 'a notification was not delivered',
    );
  }
}
