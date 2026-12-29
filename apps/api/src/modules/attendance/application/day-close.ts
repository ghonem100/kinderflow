/**
 * Closes the days that are over (BR-12; KF-S3-ATT-005). Worker process.
 *
 * A child who is still checked in is flagged for the branch manager. Nobody invents the
 * check-out: this is a record of who had the child.
 */
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { runWithAuditContext } from '../../../shared-kernel/audit/audit-context.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { rawSql } from '../../../shared-kernel/database/raw.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import { isoDay } from '../../../shared-kernel/time/calendar.ts';
import { isOver, stateOf } from '../domain/day.ts';
import { AttendanceEntries } from './entries.ts';

export const ATTENDANCE_QUEUE = 'attendance';
const CLOSE = 'close-days';
/** Branches live in different time zones, so there is no one nightly hour. */
const EVERY_MS = 15 * 60_000;
/** A tablet that was offline since yesterday sends that day in several batches. */
const SETTLES_MS = 60 * 60_000;

type Raw = Pick<PrismaService['base'], '$queryRaw'>;

@Injectable()
export class DayClose implements OnApplicationBootstrap {
  constructor(
    private readonly queues: QueueRegistry,
    private readonly prisma: PrismaService,
    private readonly entries: AttendanceEntries,
    private readonly outbox: Outbox,
    private readonly audit: AuditWriter,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(DayClose.name);
  }

  async onApplicationBootstrap(): Promise<void> {
    this.queues.registerWorker(ATTENDANCE_QUEUE, () => this.tick());
    await this.queues
      .queue(ATTENDANCE_QUEUE)
      .upsertJobScheduler(
        CLOSE,
        { every: EVERY_MS },
        { name: CLOSE, data: {}, opts: { removeOnComplete: true } },
      );
  }

  /** The next tick is the retry. */
  private async tick(): Promise<void> {
    await this.closeDue().catch((err: unknown) =>
      this.logger.error({ err }, 'attendance days could not be closed; trying again'),
    );
  }

  /** Safe to run at any time, twice, or by two workers. Returns how many days it closed. */
  async closeDue(now = new Date()): Promise<number> {
    const tenants = await this.prisma.base.$queryRaw<{ id: string }[]>`
      SELECT attendance_open_tenants() AS id`;
    let closed = 0;
    for (const { id: tenantId } of tenants) {
      const open = await this.prisma.unitOfWork(
        tenantId,
        () =>
          // In SQL so that the partial index `attendance_days_open` is used: Prisma sends the
          // status as a value, which hides it.
          rawSql().$queryRaw<{ branchId: string; date: Date; timezone: string }[]>`
          SELECT DISTINCT d.branch_id AS "branchId", d.date, b.timezone
            FROM attendance_days d
            JOIN branches b ON b.tenant_id = d.tenant_id AND b.id = d.branch_id
           WHERE d.status = 'OPEN'
           ORDER BY d.date, d.branch_id`,
      );
      for (const { branchId, date, timezone } of open)
        if (isOver(date, timezone, now))
          closed += await runWithAuditContext(
            { actorId: null, traceId: `close-${branchId}-${isoDay(date)}`, ip: null },
            () => this.prisma.unitOfWork(tenantId, () => this.close(branchId, date, now)),
          );
    }
    return closed;
  }

  private async close(branchId: string, date: Date, now: Date): Promise<number> {
    const settledBefore = new Date(now.getTime() - SETTLES_MS);
    const tx = getTenantStore()!.tx as unknown as Raw;
    // The children first, as at the gate, so that nobody is checked out halfway through.
    await tx.$queryRaw`
      SELECT c.id FROM children c
       WHERE c.id IN (SELECT child_id FROM attendance_days
                       WHERE branch_id = ${branchId}::uuid AND date = ${date}::date
                         AND status = 'OPEN' AND created_at < ${settledBefore})
       ORDER BY c.id FOR NO KEY UPDATE`;
    const days = await this.prisma.client.attendanceDay.findMany({
      where: { branchId, date, status: 'OPEN', createdAt: { lt: settledBefore } },
      select: { id: true },
    });
    if (days.length === 0) return 0;
    const entriesOf = await this.entries.of(days.map(({ id }) => id));
    const present = days.filter(({ id }) => stateOf(entriesOf(id)) === 'present');
    for (const needsReview of [true, false]) {
      const ids = days.filter((day) => present.includes(day) === needsReview).map(({ id }) => id);
      if (ids.length > 0)
        await this.prisma.client.attendanceDay.updateMany({
          where: { id: { in: ids } },
          data: { status: 'CLOSED', closedAt: now, needsReview, version: { increment: 1 } },
        });
    }
    const counts = { closed_count: days.length, needs_review_count: present.length };
    await this.outbox.publish('AttendanceDayClosed', {
      branch_id: branchId,
      date: isoDay(date),
      ...counts,
    });
    const after = { date: isoDay(date), ...counts };
    await this.audit.write({
      action: 'ATTENDANCE-DAY-CLOSED',
      entityType: 'branches',
      entityId: branchId,
      branchId,
      after,
      recordValues: Object.keys(after),
    });
    return days.length;
  }
}
