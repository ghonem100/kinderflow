import { Module } from '@nestjs/common';

import { AiModule, AiWorkerModule } from '../ai/index.ts';
import { AttendanceModule } from '../attendance/index.ts';
import { ChildrenModule } from '../children/index.ts';
import { IamModule, UserNames } from '../iam/index.ts';
import { MediaModule } from '../media/index.ts';
import { ActivitiesService } from './application/activities.service.ts';
import { ActivityMedia } from './application/activity-media.ts';
import { AuthorizationsService } from './application/authorizations.service.ts';
import { CareDueService } from './application/care-due.service.ts';
import { DayMedia } from './application/day-media.ts';
import { DayReader } from './application/day-reader.ts';
import { DosesService } from './application/doses.service.ts';
import { DraftSchedule } from './application/draft-schedule.ts';
import { ReportDrafter } from './application/drafter.ts';
import { EntryReader } from './application/entries.ts';
import { FamilyReports } from './application/family-reports.ts';
import { FeedService } from './application/feed.service.ts';
import { ActivityRecorder } from './application/recorder.ts';
import { ReportDays } from './application/report-days.ts';
import { ReportOpener } from './application/report-opener.ts';
import { ReportReader } from './application/report-reader.ts';
import { ReportStore } from './application/report-store.ts';
import { ReportsService } from './application/reports.service.ts';
import { ActivitiesController } from './presentation/activities.controller.ts';
import { MedicationController } from './presentation/medication.controller.ts';
import { FamilyReportsController, ReportsController } from './presentation/reports.controller.ts';

@Module({
  imports: [AiModule, AttendanceModule, ChildrenModule, IamModule, MediaModule],
  controllers: [
    ActivitiesController,
    MedicationController,
    ReportsController,
    FamilyReportsController,
  ],
  providers: [
    ActivitiesService,
    ActivityMedia,
    ActivityRecorder,
    AuthorizationsService,
    CareDueService,
    DayMedia,
    DayReader,
    DosesService,
    EntryReader,
    FamilyReports,
    FeedService,
    ReportDays,
    ReportDrafter,
    ReportReader,
    ReportStore,
    ReportsService,
  ],
})
export class ActivitiesModule {}

/** What the module does when an event arrives, or the day ends. Worker process only. */
@Module({
  imports: [AiWorkerModule],
  providers: [
    DayReader,
    DraftSchedule,
    ReportDays,
    ReportDrafter,
    ReportOpener,
    ReportStore,
    UserNames,
  ],
})
export class ActivitiesWorkerModule {}
