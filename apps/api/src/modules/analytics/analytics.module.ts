import { Module } from '@nestjs/common';

import { ReportFacts } from '../activities/index.ts';
import { AttendanceFacts } from '../attendance/index.ts';
import { MoneyFacts } from '../billing/index.ts';
import { CareFacts } from '../children/index.ts';
import { IncidentFacts } from '../communication/index.ts';
import { PlaceFacts } from '../tenancy/index.ts';
import { FigureReader } from './application/figure-reader.ts';
import { ProjectionWorker } from './application/projection-worker.ts';
import { Projector } from './application/projector.ts';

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
