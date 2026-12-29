/** Reports that families opened, for the daily figures (KF-S7-ANLY-002; BRD §8.1). */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { dayOf, isoDay } from '../../../shared-kernel/time/calendar.ts';

export interface ReportCounts {
  readonly published: number;
  /** By a guardian, on the day that the report is about. */
  readonly openedSameDay: number;
}

@Injectable()
export class ReportFacts {
  constructor(private readonly prisma: PrismaService) {}

  /** In a unit of work. */
  async counts(
    branchId: string,
    days: readonly string[],
  ): Promise<ReadonlyMap<string, ReportCounts>> {
    const where = { branchId, date: { in: days.map(dayOf) } };
    const published = await this.prisma.client.dailyReport.groupBy({
      by: ['date'],
      where: { ...where, status: 'PUBLISHED' },
      _count: true,
    });
    const opened = await this.prisma.client.reportOpen.groupBy({
      by: ['date'],
      where: { ...where, sameDay: true },
      _count: true,
    });
    const openedOn = new Map(opened.map(({ date, _count }) => [isoDay(date), _count]));
    return new Map(
      published.map(({ date, _count }) => {
        const day = isoDay(date);
        return [day, { published: _count, openedSameDay: openedOn.get(day) ?? 0 }];
      }),
    );
  }
}
