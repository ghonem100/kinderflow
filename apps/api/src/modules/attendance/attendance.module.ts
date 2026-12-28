import { Module } from '@nestjs/common';

import { ChildrenModule } from '../children/index.ts';
import { AttendanceEntries } from './application/entries.ts';
import { GateService } from './application/gate.service.ts';
import { PickupAlarm } from './application/pickup-alarm.ts';
import { AttendanceRecorder } from './application/recorder.ts';
import { AttendanceEventsController } from './presentation/attendance-events.controller.ts';

@Module({
  imports: [ChildrenModule],
  controllers: [AttendanceEventsController],
  providers: [AttendanceEntries, AttendanceRecorder, GateService, PickupAlarm],
})
export class AttendanceModule {}
