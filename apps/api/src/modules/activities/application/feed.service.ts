/** The days of a child as the family follows them (KF-S4-RPT-004; DISC-044). */
import { Injectable } from '@nestjs/common';

import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { ChildDays, type ChildDay } from '../../attendance/index.ts';
import { ChildAccess } from '../../children/index.ts';
import { dayOfKey, keyOfDay } from '../domain/day-key.ts';
import { DosesService, type DoseRead } from './doses.service.ts';
import { ReportReader, WITH_PLACE, type FamilyReport } from './report-reader.ts';

export interface FeedDay {
  /** Of the day, for the cursor. */
  readonly id: string;
  readonly date: Date;
  readonly timezone: string;
  /** Oldest first, as are the doses. */
  readonly attendance: ChildDay['entries'];
  readonly doses: readonly DoseRead[];
  /** The one place with activities and photos. Null until it is published (BR-13). */
  readonly report: FamilyReport | null;
}

@Injectable()
export class FeedService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly attendance: ChildDays,
    private readonly doses: DosesService,
    private readonly reader: ReportReader,
  ) {}

  /** Newest day first. A day with nothing to show is left out. */
  list(
    tenantId: string,
    access: Access,
    childId: string,
    { after, take }: Keyset,
  ): Promise<FeedDay[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const { branchId } = await this.children.find(access, childId);
      const before = after === null ? null : dayOfKey(after);
      const earlier = before === null ? {} : { lt: before };
      const attended = await this.attendance.of(childId, { before, take });
      const dosed = await this.prisma.client.medicationAdministration.groupBy({
        by: ['givenOn'],
        where: { authorization: { childId }, givenOn: earlier },
        orderBy: { givenOn: 'desc' },
        take,
      });
      const published = await this.prisma.client.dailyReport.findMany({
        where: { childId, status: 'PUBLISHED', date: earlier },
        include: WITH_PLACE,
        orderBy: { date: 'desc' },
        take,
      });
      // The newest of each are enough to know the newest of all.
      const keys = new Set(
        [...attended, ...published]
          .map(({ date }) => date.getTime())
          .concat(dosed.map(({ givenOn }) => givenOn.getTime())),
      );
      const days = [...keys]
        .sort((a, b) => b - a)
        .slice(0, take)
        .map((time) => new Date(time));
      if (days.length === 0) return [];

      const { timezone } = await this.prisma.client.branch.findFirstOrThrow({
        where: { id: branchId },
        select: { timezone: true },
      });
      const on = <T extends { readonly date: Date }>(rows: readonly T[], day: Date) =>
        rows.find(({ date }) => date.getTime() === day.getTime());
      const reports = await this.reader.family(
        published.filter(({ date }) => date >= days.at(-1)!),
      );
      const dosesOn = await this.doses.on(childId, days);
      return days.map((date) => {
        const report =
          reports.find(({ report: { date: its } }) => its.getTime() === date.getTime()) ?? null;
        return {
          id: keyOfDay(date),
          date,
          timezone: report?.report.branch.timezone ?? timezone,
          attendance: on(attended, date)?.entries ?? [],
          doses: dosesOn(date),
          report,
        };
      });
    });
  }
}
