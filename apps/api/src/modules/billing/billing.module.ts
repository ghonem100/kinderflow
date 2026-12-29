import { Module } from '@nestjs/common';

import { ChildrenModule } from '../children/index.ts';
import { UserNames } from '../iam/index.ts';
import { AgingService } from './application/aging.service.ts';
import { AssignmentStore } from './application/assignment-store.ts';
import { CycleReader } from './application/cycle-reader.ts';
import { DiscountRulesService } from './application/discount-rules.service.ts';
import { FeeAssignmentsService } from './application/fee-assignments.service.ts';
import { FeePlansService } from './application/fee-plans.service.ts';
import { InvoiceCyclesService } from './application/invoice-cycles.service.ts';
import { InvoiceRuns } from './application/invoice-runs.ts';
import { InvoiceStore } from './application/invoice-store.ts';
import { InvoicesService } from './application/invoices.service.ts';
import { NurseryClock } from './application/nursery-clock.ts';
import { Withdrawals } from './application/withdrawals.ts';
import {
  InvoiceAgingController,
  InvoiceCyclesController,
  InvoicesController,
} from './presentation/invoices.controller.ts';
import {
  DiscountRulesController,
  FeeAssignmentsController,
  FeePlansController,
} from './presentation/plans.controller.ts';

@Module({
  imports: [ChildrenModule],
  controllers: [
    DiscountRulesController,
    FeeAssignmentsController,
    FeePlansController,
    InvoiceAgingController,
    InvoiceCyclesController,
    InvoicesController,
  ],
  providers: [
    AgingService,
    AssignmentStore,
    CycleReader,
    DiscountRulesService,
    FeeAssignmentsService,
    FeePlansService,
    InvoiceCyclesService,
    InvoiceStore,
    InvoicesService,
    NurseryClock,
    UserNames,
  ],
})
export class BillingModule {}

/** What the module does when an event arrives, or in the background. Worker process only. */
@Module({
  providers: [
    AssignmentStore,
    CycleReader,
    DiscountRulesService,
    InvoiceRuns,
    InvoiceStore,
    NurseryClock,
    Withdrawals,
  ],
  exports: [InvoiceRuns],
})
export class BillingWorkerModule {}
