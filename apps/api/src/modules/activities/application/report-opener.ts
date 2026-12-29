/** Every child who comes has a report for the day, empty at first (KF-S4-RPT-001). Worker. */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { DomainEvents } from '../../../shared-kernel/outbox/domain-events.ts';
import { todayIn } from '../../../shared-kernel/time/calendar.ts';
import { ReportDays } from './report-days.ts';

@Injectable()
export class ReportOpener {
  constructor(events: DomainEvents, prisma: PrismaService, reports: ReportDays) {
    events.on('ChildCheckedIn', async ({ data }) => {
      const child = await prisma.client.child.findFirst({
        where: { id: data.child_id },
        include: { branch: { select: { timezone: true } } },
      });
      // Without a classroom nobody writes about them yet. The first activity opens it then.
      if (!child || child.classroomId === null) return;
      const date = todayIn(child.branch.timezone, new Date(data.occurred_at));
      await reports.open(child, child.classroomId, date);
    });
  }
}
