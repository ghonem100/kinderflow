import { Module } from '@nestjs/common';

import { ChildrenModule } from '../children/index.ts';
import { IamModule } from '../iam/index.ts';
import { ActivitiesService } from './application/activities.service.ts';
import { DayReader } from './application/day-reader.ts';
import { ReportDrafter } from './application/drafter.ts';
import { EntryReader } from './application/entries.ts';
import { FamilyReports } from './application/family-reports.ts';
import { ActivityRecorder } from './application/recorder.ts';
import { ReportDays } from './application/report-days.ts';
import { ReportOpener } from './application/report-opener.ts';
import { ReportReader } from './application/report-reader.ts';
import { ReportStore } from './application/report-store.ts';
import { ReportsService } from './application/reports.service.ts';
import { ActivitiesController } from './presentation/activities.controller.ts';
import { FamilyReportsController, ReportsController } from './presentation/reports.controller.ts';

@Module({
  imports: [ChildrenModule, IamModule],
  controllers: [ActivitiesController, ReportsController, FamilyReportsController],
  providers: [
    ActivitiesService,
    ActivityRecorder,
    DayReader,
    EntryReader,
    FamilyReports,
    ReportDays,
    ReportDrafter,
    ReportReader,
    ReportStore,
    ReportsService,
  ],
})
export class ActivitiesModule {}

/** What the module does when an event arrives. Worker process only. */
@Module({ providers: [ReportDays, ReportOpener] })
export class ActivitiesWorkerModule {}
