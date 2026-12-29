/**
 * Keeps `kpi_daily_snapshots` right (KF-S7-ANLY-002; SAD §3.3). It never adds to a figure: it
 * works the whole day out again and stores that, so an event that comes twice, late or not at
 * all does no harm, and the table can be thrown away at any time.
 */
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { rawSql } from '../../../shared-kernel/database/raw.ts';
import {
  dayOf,
  daysBetween,
  daysLater,
  isoDay,
  todayIn,
} from '../../../shared-kernel/time/calendar.ts';
import { differences } from './figures.ts';
import { FigureReader, type FigureBranch } from './figure-reader.ts';

/** Days in one transaction. */
const AT_ONCE = 31;

export interface ProjectOptions {
  /** The first day. Left out: from the day on which the branch was made. */
  readonly since?: string;
  /** A stored figure that is wrong is a fault, and not just news. */
  readonly settled?: boolean;
  readonly now?: Date;
}

@Injectable()
export class Projector {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reader: FigureReader,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(Projector.name);
  }

  /** Every branch of a nursery, up to today. Returns how many days had to be corrected. */
  async project(
    tenantId: string,
    { since = '', settled = false, now = new Date() }: ProjectOptions = {},
  ): Promise<number> {
    const branches = await this.prisma.unitOfWork(tenantId, () =>
      this.prisma.client.branch.findMany({
        select: { id: true, timezone: true, createdAt: true },
        orderBy: { id: 'asc' },
      }),
    );
    let corrected = 0;
    for (const { createdAt, ...branch } of branches) {
      const first = isoDay(todayIn(branch.timezone, createdAt));
      const today = isoDay(todayIn(branch.timezone, now));
      let from = since > first ? since : first;
      while (from <= today) {
        const last = daysLater(from, AT_ONCE - 1);
        const days = daysBetween(from, last < today ? last : today);
        corrected += await this.prisma.unitOfWork(tenantId, () =>
          this.store(tenantId, branch, days, settled, now),
        );
        from = daysLater(last, 1);
      }
    }
    return corrected;
  }

  /** Throws the figures of a nursery away and works them all out again. */
  async rebuild(tenantId: string, now = new Date()): Promise<void> {
    await this.prisma.unitOfWork(tenantId, async () => {
      await this.inTurn(tenantId);
      await this.prisma.client.kpiDailySnapshot.deleteMany();
    });
    await this.project(tenantId, { now });
  }

  private async store(
    tenantId: string,
    branch: FigureBranch,
    days: readonly string[],
    settled: boolean,
    now: Date,
  ): Promise<number> {
    await this.inTurn(tenantId);
    const right = await this.reader.of(branch, days);
    const where = { branchId: branch.id, date: { in: days.map(dayOf) } };
    const stored = await this.prisma.client.kpiDailySnapshot.findMany({ where });
    const wrong = stored
      .map((row) => ({
        date: isoDay(row.date),
        fields: differences(row, right.get(isoDay(row.date))!),
      }))
      .filter(({ fields }) => fields.length > 0);
    if (settled)
      for (const { date, fields } of wrong)
        this.logger.warn(
          { tenantId, branchId: branch.id, date, fields },
          'a daily figure was wrong and is corrected',
        );
    const there = new Set(stored.map(({ date }) => isoDay(date)));
    const replaced = new Set(wrong.map(({ date }) => date));
    const fresh = days.filter((date) => !there.has(date) || replaced.has(date));
    if (replaced.size > 0)
      await this.prisma.client.kpiDailySnapshot.deleteMany({
        where: { branchId: branch.id, date: { in: [...replaced].map(dayOf) } },
      });
    await this.prisma.client.kpiDailySnapshot.updateMany({ where, data: { computedAt: now } });
    if (fresh.length > 0)
      await this.prisma.client.kpiDailySnapshot.createMany({
        data: fresh.map((date) => ({
          tenantId,
          branchId: branch.id,
          date: dayOf(date),
          ...right.get(date)!,
          computedAt: now,
        })),
      });
    return replaced.size;
  }

  /** One at a time in a nursery: what is read after the lock is newer than what is stored. */
  private async inTurn(tenantId: string): Promise<void> {
    await rawSql().$executeRaw`
      SELECT pg_advisory_xact_lock(hashtext('kpi_daily_snapshots'), hashtext(${tenantId}))`;
  }
}
