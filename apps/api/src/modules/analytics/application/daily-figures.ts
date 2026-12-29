/** Reads `kpi_daily_snapshots`. */
import { Injectable } from '@nestjs/common';

import type { KpiDailySnapshot } from '../../../generated/prisma/client.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { dayOf, daysLater, isoDay } from '../../../shared-kernel/time/calendar.ts';
import type { DayFigures } from '../domain/kpis.ts';
import type { Range } from '../domain/range.ts';

/** In minor units a nursery stays far below what a number holds exactly. */
const exact = (sum: bigint): number => Number(sum);

const figuresOf = (row: KpiDailySnapshot): DayFigures => ({
  branchId: row.branchId,
  date: isoDay(row.date),
  computedAt: row.computedAt,
  enrolled: row.enrolled,
  capacity: row.capacity,
  present: row.present,
  reportsPublished: row.reportsPublished,
  reportsOpened: row.reportsOpened,
  incidents: row.incidents,
  issued: exact(row.issuedMinor),
  credited: exact(row.creditedMinor),
  collected: exact(row.collectedMinor),
  cycle: { billed: exact(row.cycleBilledMinor), paid: exact(row.cyclePaidMinor) },
  previousCycle: { billed: exact(row.previousBilledMinor), paid: exact(row.previousPaidMinor) },
  open: {
    not_due: { balance: exact(row.notDueMinor), invoices: row.notDueCount },
    days_1_30: { balance: exact(row.days1To30Minor), invoices: row.days1To30Count },
    days_31_60: { balance: exact(row.days31To60Minor), invoices: row.days31To60Count },
    days_61_90: { balance: exact(row.days61To90Minor), invoices: row.days61To90Count },
    days_over_90: { balance: exact(row.daysOver90Minor), invoices: row.daysOver90Count },
  },
});

@Injectable()
export class DailyFigures {
  constructor(private readonly prisma: PrismaService) {}

  /** By date, the oldest first. In a unit of work. */
  async of(branchIds: Iterable<string>, { from, to }: Range): Promise<DayFigures[]> {
    const rows = await this.prisma.client.kpiDailySnapshot.findMany({
      where: { branchId: { in: [...branchIds] }, date: { gte: dayOf(from), lte: dayOf(to) } },
      orderBy: [{ date: 'asc' }, { branchId: 'asc' }],
    });
    return rows.map(figuresOf);
  }

  /** Today's, and yesterday's of a branch that has none yet: `newestOf` picks. */
  latest(branchIds: Iterable<string>, today: string): Promise<DayFigures[]> {
    // The day at a branch may be one ahead of the nursery's.
    return this.of(branchIds, { from: daysLater(today, -1), to: daysLater(today, 1) });
  }
}

/** How old the oldest of these is. */
export const projectedAt = (days: readonly DayFigures[]): Date | null =>
  days.reduce<Date | null>(
    (oldest, { computedAt }) => (oldest === null || computedAt < oldest ? computedAt : oldest),
    null,
  );
