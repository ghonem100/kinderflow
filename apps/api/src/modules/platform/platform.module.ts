import { Module } from '@nestjs/common';

import { CryptoModule } from '../../shared-kernel/crypto/field-cipher.ts';
import { S3Probe } from '../../shared-kernel/storage/s3-probe.ts';
import { BranchLeadsModule, IamModule } from '../iam/index.ts';
import { TenancyModule } from '../tenancy/index.ts';
import { ArchiveWorker } from './application/archive-worker.ts';
import { ArchivesService } from './application/archives.service.ts';
import { BreakGlassService } from './application/break-glass.service.ts';
import { FlagAdmin } from './application/flag-admin.service.ts';
import { HealthService } from './application/health.service.ts';
import { LifecycleService } from './application/lifecycle.service.ts';
import { OwnersService } from './application/owners.service.ts';
import { TenantService } from './application/tenant.service.ts';
import { TenantStates } from './application/tenant-state.ts';
import {
  BreakGlassController,
  GrantHistoryController,
} from './presentation/break-glass.controller.ts';
import { ArchiveController, TenantArchiveController } from './presentation/archive.controller.ts';
import { OwnersController } from './presentation/owners.controller.ts';
import { OperationsController } from './presentation/operations.controller.ts';
import { TenantController } from './presentation/tenant.controller.ts';

@Module({
  imports: [BranchLeadsModule, IamModule, TenancyModule],
  controllers: [
    ArchiveController,
    TenantArchiveController,
    TenantController,
    OwnersController,
    OperationsController,
    BreakGlassController,
    GrantHistoryController,
  ],
  providers: [
    ArchivesService,
    BreakGlassService,
    FlagAdmin,
    HealthService,
    LifecycleService,
    OwnersService,
    S3Probe,
    TenantService,
    TenantStates,
  ],
})
export class PlatformModule {}

/** Makes the full exports. Worker process only. */
@Module({ imports: [CryptoModule], providers: [ArchiveWorker] })
export class PlatformWorkerModule {}
