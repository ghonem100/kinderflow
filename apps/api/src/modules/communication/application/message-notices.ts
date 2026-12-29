/** Tells the other side of a message (KF-S5-COMM-003). Worker process only. */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { DomainEvents } from '../../../shared-kernel/outbox/domain-events.ts';
import { BranchLeads, ClassroomTeachers } from '../../iam/index.ts';
import { goesOn, IN_CONVERSATION } from './conversation-access.ts';
import { Notifier } from './notifier.ts';

@Injectable()
export class MessageNotices {
  constructor(
    events: DomainEvents,
    prisma: PrismaService,
    leads: BranchLeads,
    teachers: ClassroomTeachers,
    notifier: Notifier,
  ) {
    events.on('MessageSent', async (event) => {
      const { conversation, ...message } = await prisma.client.message.findFirstOrThrow({
        where: { id: event.data.message_id },
        include: { conversation: { include: { child: IN_CONVERSATION } } },
      });
      const { parentUserId, teacherUserId, branchId } = conversation;
      // It was recalled, or one of the two has nothing to do with the child any more.
      const teaches = await teachers.teaching([teacherUserId]);
      if (message.recalledAt !== null || !goesOn(conversation, teaches)) return;
      let to: readonly string[] = [parentUserId];
      if (message.fromParent)
        to = teacherUserId === null ? await leads.desk(branchId) : [teacherUserId];
      return notifier.tell(
        'MESSAGES',
        event,
        to.filter((userId) => userId !== message.senderId),
      );
    });
  }
}
