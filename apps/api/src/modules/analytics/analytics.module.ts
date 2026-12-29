import { Module } from '@nestjs/common';

import { ReportFacts } from '../activities/index.ts';
import { AttendanceFacts } from '../attendance/index.ts';
import { MoneyFacts } from '../billing/index.ts';
import { CareFacts } from '../children/index.ts';
import { IncidentFacts } from '../communication/index.ts';
import { PlaceFacts } from '../tenancy/index.ts';
import { DailyFigures } from './application/daily-figures.ts';
import { FigureReader } from './application/figure-reader.ts';
import { OverviewService } from './application/overview.service.ts';
import { ProjectionWorker } from './application/projection-worker.ts';
import { Projector } from './application/projector.ts';
import { FigureSight } from './application/sight.ts';
import { TrendsService } from './application/trends.service.ts';
import { AnalyticsController } from './presentation/analytics.controller.ts';

@Module({
  controllers: [AnalyticsController],
  providers: [DailyFigures, FigureSight, IncidentFacts, OverviewService, TrendsService],
})
export class AnalyticsModule {}

/** Works the daily figures out. Needs nothing but the database. */
@Module({
  providers: [
    AttendanceFacts,
    CareFacts,
    FigureReader,
    IncidentFacts,
    MoneyFacts,
    PlaceFacts,
    Projector,
    ReportFacts,
  ],
  exports: [Projector],
})
export class ProjectionModule {}

/** What the module does when an event arrives, or in the background. Worker process only. */
@Module({ imports: [ProjectionModule], providers: [ProjectionWorker] })
export class AnalyticsWorkerModule {}
