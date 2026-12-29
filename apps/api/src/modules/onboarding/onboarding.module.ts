import { Module } from '@nestjs/common';

import { BillingModule } from '../billing/index.ts';
import { ChildrenModule } from '../children/index.ts';
import { TenancyModule } from '../tenancy/index.ts';
import { ImportCheckService } from './application/import-check.service.ts';
import { ImportService } from './application/import.service.ts';
import { NurseryPlaces } from './application/nursery-places.ts';
import { ImportController } from './presentation/import.controller.ts';

@Module({
  imports: [BillingModule, ChildrenModule, TenancyModule],
  controllers: [ImportController],
  providers: [ImportCheckService, ImportService, NurseryPlaces],
})
export class OnboardingModule {}
