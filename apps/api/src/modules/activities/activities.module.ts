import { Module } from '@nestjs/common';

import { ChildrenModule } from '../children/index.ts';
import { IamModule } from '../iam/index.ts';
import { ActivitiesService } from './application/activities.service.ts';
import { EntryReader } from './application/entries.ts';
import { ActivityRecorder } from './application/recorder.ts';
import { ReportDays } from './application/report-days.ts';
import { ActivitiesController } from './presentation/activities.controller.ts';

@Module({
  imports: [ChildrenModule, IamModule],
  controllers: [ActivitiesController],
  providers: [ActivitiesService, ActivityRecorder, EntryReader, ReportDays],
})
export class ActivitiesModule {}
