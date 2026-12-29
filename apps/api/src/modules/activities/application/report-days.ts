/** The report of a child's day, as far as the activities need it (KF-S4-RPT-001). */
import { Injectable } from '@nestjs/common';

import type { DailyReport } from '../../../generated/prisma/client.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';

interface Seated {
  readonly id: string;
  readonly tenantId: string;
  readonly branchId: string;
}

export const isApproved = ({ status }: Pick<DailyReport, 'status'>): boolean =>
  status === 'APPROVED' || status === 'PUBLISHED';

@Injectable()
export class ReportDays {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Inside a unit of work. Every day with a check-in or an activity has a report, which
   * starts empty. Safe to repeat, and to race.
   */
  async open(child: Seated, classroomId: string, date: Date): Promise<DailyReport> {
    const { id: childId, tenantId, branchId } = child;
    await this.prisma.client.dailyReport.createMany({
      data: [{ tenantId, childId, branchId, classroomId, date }],
      skipDuplicates: true,
    });
    return this.prisma.client.dailyReport.findFirstOrThrow({ where: { childId, date } });
  }

  /** FL-07: what is approved stays as it was. With the child locked, as an approval does. */
  async requireOpen(childId: string, date: Date): Promise<void> {
    const report = await this.prisma.client.dailyReport.findFirst({
      where: { childId, date },
      select: { status: true },
    });
    if (report && isApproved(report)) throw new AppError('REPORT_ALREADY_APPROVED');
  }

  /** Whether the report of this child and day is approved. */
  async approved(
    days: readonly { readonly childId: string; readonly date: Date }[],
  ): Promise<(day: { readonly childId: string; readonly date: Date }) => boolean> {
    const keyOf = ({ childId, date }: { readonly childId: string; readonly date: Date }) =>
      `${childId} ${date.getTime()}`;
    const rows =
      days.length === 0
        ? []
        : await this.prisma.client.dailyReport.findMany({
            where: {
              childId: { in: [...new Set(days.map(({ childId }) => childId))] },
              date: { in: [...new Map(days.map(({ date }) => [date.getTime(), date])).values()] },
              status: { in: ['APPROVED', 'PUBLISHED'] },
            },
            select: { childId: true, date: true },
          });
    const found = new Set(rows.map(keyOf));
    return (day) => found.has(keyOf(day));
  }
}
