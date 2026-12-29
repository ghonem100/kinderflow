import { Module } from '@nestjs/common';

import { PlanService, StorageQuota, TenancyModule } from '../tenancy/index.ts';
import { MadeFiles } from './application/made-files.ts';
import { MediaFiles } from './application/media-files.ts';
import { MediaOwners } from './application/media-owners.ts';
import { MediaWorker } from './application/media-worker.ts';
import { MediaService } from './application/media.service.ts';
import { MediaController } from './presentation/media.controller.ts';

@Module({
  imports: [TenancyModule],
  controllers: [MediaController],
  providers: [MadeFiles, MediaFiles, MediaOwners, MediaService],
  exports: [MadeFiles, MediaFiles, MediaOwners],
})
export class MediaModule {}

/** For what other modules make in the worker. Needs only the database and the storage. */
@Module({ providers: [MadeFiles], exports: [MadeFiles] })
export class MadeFilesModule {}

/** Prepares the files. Worker process only. */
@Module({ providers: [MediaWorker, PlanService, StorageQuota] })
export class MediaWorkerModule {}
