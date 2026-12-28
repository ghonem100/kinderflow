import { Module } from '@nestjs/common';

import { PlanService, StorageQuota, TenancyModule } from '../tenancy/index.ts';
import { MediaFiles } from './application/media-files.ts';
import { MediaOwners } from './application/media-owners.ts';
import { MediaWorker } from './application/media-worker.ts';
import { MediaService } from './application/media.service.ts';
import { MediaController } from './presentation/media.controller.ts';

@Module({
  imports: [TenancyModule],
  controllers: [MediaController],
  providers: [MediaFiles, MediaOwners, MediaService],
  exports: [MediaFiles, MediaOwners],
})
export class MediaModule {}

/** Prepares the files. Worker process only. */
@Module({ providers: [MediaWorker, PlanService, StorageQuota] })
export class MediaWorkerModule {}
