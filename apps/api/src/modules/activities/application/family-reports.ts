/** The published reports of a child. Nobody gets any other here (BR-13; FL-10). */
import { Injectable } from '@nestjs/common';

import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { dayOf } from '../../../shared-kernel/time/calendar.ts';
import { ChildAccess } from '../../children/index.ts';
import { dayOfKey, keyOfDay } from '../domain/day-key.ts';
import { ReportReader, WITH_PLACE, type FamilyReport } from './report-reader.ts';

@Injectable()
export class FamilyReports {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly reader: ReportReader,
  ) {}

  /** Newest day first. Each row carries the key of its day for the cursor. */
  list(
    tenantId: string,
    access: Access,
    childId: string,
    { after, take }: Keyset,
  ): Promise<(FamilyReport & { readonly id: string })[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      await this.children.find(access, childId);
      const reports = await this.prisma.client.dailyReport.findMany({
        where: {
          childId,
          status: 'PUBLISHED',
          ...(after === null ? {} : { date: { lt: dayOfKey(after) } }),
        },
        include: WITH_PLACE,
        orderBy: { date: 'desc' },
        take,
      });
      return (await this.reader.family(reports)).map((family) => ({
        id: keyOfDay(family.report.date),
        ...family,
      }));
    });
  }

  get(tenantId: string, access: Access, childId: string, date: string): Promise<FamilyReport> {
    return this.prisma.unitOfWork(tenantId, async () => {
      await this.children.find(access, childId);
      const report = await this.prisma.client.dailyReport.findFirst({
        where: { childId, date: dayOf(date), status: 'PUBLISHED' },
        include: WITH_PLACE,
      });
      if (!report) throw new AppError('RESOURCE_NOT_FOUND');
      return (await this.reader.family([report]))[0]!;
    });
  }
}
