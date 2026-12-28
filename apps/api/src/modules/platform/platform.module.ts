import { Module } from '@nestjs/common';

import { IamModule } from '../iam/index.ts';
import { TenancyModule } from '../tenancy/index.ts';
import { TenantService } from './application/tenant.service.ts';
import { TenantController } from './presentation/tenant.controller.ts';

@Module({
  imports: [IamModule, TenancyModule],
  controllers: [TenantController],
  providers: [TenantService],
})
export class PlatformModule {}
