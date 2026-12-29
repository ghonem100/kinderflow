import { Module } from '@nestjs/common';

import { S3Probe } from '../../shared-kernel/storage/s3-probe.ts';
import { BranchLeadsModule, IamModule } from '../iam/index.ts';
import { TenancyModule } from '../tenancy/index.ts';
import { FlagAdmin } from './application/flag-admin.service.ts';
import { HealthService } from './application/health.service.ts';
import { LifecycleService } from './application/lifecycle.service.ts';
import { TenantService } from './application/tenant.service.ts';
import { TenantStates } from './application/tenant-state.ts';
import { OperationsController } from './presentation/operations.controller.ts';
import { TenantController } from './presentation/tenant.controller.ts';

@Module({
  imports: [BranchLeadsModule, IamModule, TenancyModule],
  controllers: [TenantController, OperationsController],
  providers: [FlagAdmin, HealthService, LifecycleService, S3Probe, TenantService, TenantStates],
})
export class PlatformModule {}
