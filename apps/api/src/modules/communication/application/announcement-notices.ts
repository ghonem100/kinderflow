/** Tells the families in the audience of an announcement (KF-S5-COMM-005). Worker process only. */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { DomainEvents } from '../../../shared-kernel/outbox/domain-events.ts';
import { IN_CARE } from '../../children/index.ts';
import { Notifier } from './notifier.ts';

@Injectable()
export class AnnouncementNotices {
  constructor(events: DomainEvents, prisma: PrismaService, notifier: Notifier) {
    events.on('AnnouncementPublished', async (event) => {
      const { branch_id: branchId, classroom_id: classroomId } = event.data;
      const child = {
        deletedAt: null,
        status: { in: [...IN_CARE] },
        ...(branchId !== null && { branchId }),
        ...(classroomId !== null && { classroomId }),
      };
      const guardians = await prisma.client.guardian.findMany({
        where: {
          deletedAt: null,
          user: { status: { in: ['ACTIVE', 'LOCKED'] }, deletedAt: null },
          children: { some: { child } },
        },
        select: { userId: true },
      });
      return notifier.tell(
        'ANNOUNCEMENTS',
        event,
        guardians.map(({ userId }) => userId),
      );
    });
  }
}
