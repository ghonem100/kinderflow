import { Module } from '@nestjs/common';

import { ChildContactsModule, ChildrenModule } from '../children/index.ts';
import { BranchLeadsModule } from '../iam/index.ts';
import { AttendanceNotices } from './application/attendance-notices.ts';
import { InboxService } from './application/inbox.service.ts';
import { Notifier } from './application/notifier.ts';
import { ReportNotices } from './application/report-notices.ts';
import { NotificationsController } from './presentation/notifications.controller.ts';

@Module({
  imports: [ChildrenModule],
  controllers: [NotificationsController],
  providers: [InboxService],
})
export class CommunicationModule {}

/** What the module does when an event arrives. Worker process only. */
@Module({
  imports: [BranchLeadsModule, ChildContactsModule],
  providers: [AttendanceNotices, Notifier, ReportNotices],
})
export class CommunicationWorkerModule {}
