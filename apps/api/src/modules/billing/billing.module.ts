import { Module } from '@nestjs/common';

import { ChildrenModule } from '../children/index.ts';
import { AssignmentStore } from './application/assignment-store.ts';
import { DiscountRulesService } from './application/discount-rules.service.ts';
import { FeeAssignmentsService } from './application/fee-assignments.service.ts';
import { FeePlansService } from './application/fee-plans.service.ts';
import { NurseryClock } from './application/nursery-clock.ts';
import { Withdrawals } from './application/withdrawals.ts';
import {
  DiscountRulesController,
  FeeAssignmentsController,
  FeePlansController,
} from './presentation/plans.controller.ts';

@Module({
  imports: [ChildrenModule],
  controllers: [DiscountRulesController, FeeAssignmentsController, FeePlansController],
  providers: [
    AssignmentStore,
    DiscountRulesService,
    FeeAssignmentsService,
    FeePlansService,
    NurseryClock,
  ],
})
export class BillingModule {}

/** What the module does when an event arrives. Worker process only. */
@Module({ providers: [AssignmentStore, Withdrawals] })
export class BillingWorkerModule {}
