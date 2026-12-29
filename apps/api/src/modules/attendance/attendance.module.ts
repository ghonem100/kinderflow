import { Module } from '@nestjs/common';

import { ChildrenModule } from '../children/index.ts';
import { IamModule } from '../iam/index.ts';
import { AmendmentsService } from './application/amendments.service.ts';
import { BranchChoice } from './application/branch-choice.ts';
import { ChildDays } from './application/child-days.ts';
import { DayClose } from './application/day-close.ts';
import { DaysService } from './application/days.service.ts';
import { AttendanceEntries } from './application/entries.ts';
import { GateService } from './application/gate.service.ts';
import { PickupAlarm } from './application/pickup-alarm.ts';
import { PresenceService } from './application/presence.service.ts';
import { AttendanceRecorder } from './application/recorder.ts';
import { ReviewsService } from './application/reviews.service.ts';
import { SyncStateService } from './application/sync-state.service.ts';
import { SyncService } from './application/sync.service.ts';
import { AttendanceDaysController } from './presentation/attendance-days.controller.ts';
import { AttendanceEventsController } from './presentation/attendance-events.controller.ts';
import { AttendanceSyncController } from './presentation/attendance-sync.controller.ts';

@Module({
  imports: [ChildrenModule, IamModule],
  controllers: [AttendanceEventsController, AttendanceSyncController, AttendanceDaysController],
  providers: [
    AmendmentsService,
    AttendanceEntries,
    AttendanceRecorder,
    BranchChoice,
    ChildDays,
    DaysService,
    GateService,
    PickupAlarm,
    PresenceService,
    ReviewsService,
    SyncService,
    SyncStateService,
  ],
  exports: [ChildDays, PresenceService],
})
export class AttendanceModule {}

@Module({ providers: [AttendanceEntries, DayClose] })
export class AttendanceWorkerModule {}
