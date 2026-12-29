/**
 * When the daily figures are worked out (KF-S7-ANLY-002). Worker process.
 *
 * An event brings those of its day up to date within seconds. A tick does it for today in
 * any case, so that there is a row for a day without events. In the night the last weeks are
 * checked against the domain tables, for what no event told.
 */
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { DomainEventPayloads, EmittedEventName } from '@kf/contracts';
import type { Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { DomainEvents } from '../../../shared-kernel/outbox/domain-events.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import { daysLater, isoDay, minutesIn, todayIn } from '../../../shared-kernel/time/calendar.ts';
import { Projector } from './projector.ts';

export const PROJECTIONS_QUEUE = 'projections';
const TICK = 'tick';
const EVERY_MS = 5 * 60_000;
/** Several events at once make one job. */
const WAIT_MS = 3_000;
/** After this hour the days before are settled. */
const NIGHT_MINUTES = 3 * 60;
/** How far back the nightly check looks: more than a billing cycle. */
export const CHECKED_DAYS = 35;

const TOLD_BY = [
  'AttendanceAmended',
  'AttendanceDayClosed',
  'ChildCheckedIn',
  'ChildEnrolled',
  'ChildWithdrawn',
  'CreditIssued',
  'IncidentFiled',
  'InvoiceIssued',
  'InvoiceOverdue',
  'PaymentRecorded',
  'ReportPublished',
] as const satisfies readonly EmittedEventName[];

interface ProjectionJob {
  readonly tenantId: string;
  readonly since: string;
  readonly settled: boolean;
}

/** The first day that an event changes, when it is about one. */
function dayOfEvent(data: DomainEventPayloads[(typeof TOLD_BY)[number]]): string | null {
  if ('date' in data) return data.date;
  if ('withdrawn_on' in data) return data.withdrawn_on;
  return 'occurred_at' in data ? data.occurred_at.slice(0, 10) : null;
}

@Injectable()
export class ProjectionWorker implements OnApplicationBootstrap {
  constructor(
    private readonly queues: QueueRegistry,
    private readonly prisma: PrismaService,
    private readonly projector: Projector,
    events: DomainEvents,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ProjectionWorker.name);
    for (const type of TOLD_BY)
      events.on(type, ({ tenantId, data }) =>
        Promise.resolve(() => this.soon(tenantId, dayOfEvent(data))),
      );
  }

  async onApplicationBootstrap(): Promise<void> {
    this.queues.registerWorker(PROJECTIONS_QUEUE, async ({ name, data }: Job<ProjectionJob>) => {
      if (name === TICK) await this.tick();
      else await this.projector.project(data.tenantId, data);
    });
    await this.queues
      .queue(PROJECTIONS_QUEUE)
      .upsertJobScheduler(
        TICK,
        { every: EVERY_MS },
        { name: TICK, data: {}, opts: { removeOnComplete: true } },
      );
  }

  /** The next tick is the retry. */
  private async tick(): Promise<void> {
    await this.look().catch((err: unknown) =>
      this.logger.error({ err }, 'the daily figures could not be planned; trying again'),
    );
  }

  /** Plans the work of every nursery. */
  async look(now = new Date()): Promise<void> {
    const tenants = await this.prisma.unitOfWork(null, () =>
      this.prisma.client.organization.findMany({
        where: { deletedAt: null, status: { not: 'DELETED' } },
        select: { id: true },
      }),
    );
    for (const { id } of tenants) {
      await this.soon(id, null, now);
      const settings = await this.prisma.unitOfWork(id, () =>
        this.prisma.client.tenantSettings.findFirst({ select: { timezone: true } }),
      );
      if (!settings || minutesIn(settings.timezone, now) < NIGHT_MINUTES) continue;
      const today = isoDay(todayIn(settings.timezone, now));
      await this.queues.queue<ProjectionJob>(PROJECTIONS_QUEUE).add(
        'check',
        { tenantId: id, since: daysLater(today, -CHECKED_DAYS), settled: true },
        // The queue remembers the job, so that there is one a night.
        { jobId: `check-${id}-${today}`, removeOnComplete: { age: 48 * 3600 } },
      );
    }
  }

  /** From the day before, because the day of an event may have begun earlier at the branch. */
  private async soon(tenantId: string, day: string | null, now = new Date()): Promise<void> {
    const since = daysLater(day ?? isoDay(now), -1);
    await this.queues
      .queue<ProjectionJob>(PROJECTIONS_QUEUE)
      .add(
        'refresh',
        { tenantId, since, settled: false },
        { jobId: `refresh-${tenantId}-${since}`, delay: WAIT_MS, removeOnComplete: true },
      );
  }
}
