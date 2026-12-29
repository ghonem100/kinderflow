import { Module } from '@nestjs/common';

import { ChildrenModule } from '../children/index.ts';
import { UserNames } from '../iam/index.ts';
import { AgingService } from './application/aging.service.ts';
import { AssignmentStore } from './application/assignment-store.ts';
import { BalancesService } from './application/balances.service.ts';
import { CreditNotesService } from './application/credit-notes.service.ts';
import { CycleReader } from './application/cycle-reader.ts';
import { DiscountRulesService } from './application/discount-rules.service.ts';
import { FeeAssignmentsService } from './application/fee-assignments.service.ts';
import { FeePlansService } from './application/fee-plans.service.ts';
import { GuardianSight } from './application/guardian-sight.ts';
import { InvoiceCyclesService } from './application/invoice-cycles.service.ts';
import { InvoiceRuns } from './application/invoice-runs.ts';
import { InvoiceStore } from './application/invoice-store.ts';
import { InvoicesService } from './application/invoices.service.ts';
import { Ledger } from './application/ledger.ts';
import { NurseryClock } from './application/nursery-clock.ts';
import { OverdueInvoices } from './application/overdue.ts';
import { PaymentsService } from './application/payments.service.ts';
import { Withdrawals } from './application/withdrawals.ts';
import {
  InvoiceAgingController,
  InvoiceCyclesController,
  InvoicesController,
} from './presentation/invoices.controller.ts';
import {
  BalancesController,
  CreditNotesController,
  PaymentsController,
} from './presentation/payments.controller.ts';
import {
  DiscountRulesController,
  FeeAssignmentsController,
  FeePlansController,
} from './presentation/plans.controller.ts';

@Module({
  imports: [ChildrenModule],
  controllers: [
    BalancesController,
    CreditNotesController,
    DiscountRulesController,
    FeeAssignmentsController,
    FeePlansController,
    InvoiceAgingController,
    InvoiceCyclesController,
    InvoicesController,
    PaymentsController,
  ],
  providers: [
    AgingService,
    AssignmentStore,
    BalancesService,
    CreditNotesService,
    CycleReader,
    DiscountRulesService,
    FeeAssignmentsService,
    FeePlansService,
    GuardianSight,
    InvoiceCyclesService,
    InvoiceStore,
    InvoicesService,
    Ledger,
    NurseryClock,
    PaymentsService,
    UserNames,
  ],
  exports: [FeeAssignmentsService, FeePlansService],
})
export class BillingModule {}

/** What the module does when an event arrives, or in the background. Worker process only. */
@Module({
  providers: [
    AssignmentStore,
    CycleReader,
    InvoiceRuns,
    InvoiceStore,
    Ledger,
    NurseryClock,
    OverdueInvoices,
    Withdrawals,
  ],
  exports: [InvoiceRuns],
})
export class BillingWorkerModule {}
