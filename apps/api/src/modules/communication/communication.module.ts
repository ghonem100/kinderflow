import { Module } from '@nestjs/common';

import { ChildContactsModule } from '../children/index.ts';
import { BranchLeadsModule } from '../iam/index.ts';
import { AttendanceNotices } from './application/attendance-notices.ts';
import { Notifier } from './application/notifier.ts';

/** What the module does when an event arrives. Worker process only. */
@Module({
  imports: [BranchLeadsModule, ChildContactsModule],
  providers: [AttendanceNotices, Notifier],
})
export class CommunicationWorkerModule {}
