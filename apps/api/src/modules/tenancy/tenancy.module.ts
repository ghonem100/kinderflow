import { Module } from '@nestjs/common';

import { BranchService } from './application/branch.service.ts';
import { ClassroomService } from './application/classroom.service.ts';
import { FeatureFlags } from './application/feature-flags.service.ts';
import { OrganizationService } from './application/organization.service.ts';
import { PlanService } from './application/plan.service.ts';
import { BranchController } from './presentation/branch.controller.ts';
import { ClassroomController } from './presentation/classroom.controller.ts';
import { OrganizationController } from './presentation/organization.controller.ts';

@Module({
  controllers: [OrganizationController, BranchController, ClassroomController],
  providers: [BranchService, ClassroomService, FeatureFlags, OrganizationService, PlanService],
  exports: [ClassroomService, FeatureFlags, PlanService],
})
export class TenancyModule {}
