# `modules/billing` — Billing

**Domain Model:** Part 2 §2.7 Billing (Invoices, Payments, Discounts, Fee Plans)
**SAD:** §3.1 Module Map, row **Billing** — Fee plans, discounts, invoice generation, payments, credits, reminders, aging.

Sprint 6 built it. What the specifications left open, and what was chosen, is DISC-048.

## The calculations (`domain/`)

Pure functions, so they are tested by the thousand (`billing-sequences.test.mjs`) and by changing
them (`pnpm test:mutation`). An amount is `Money` from `@kf/shared`, in piastres, and never a number
with decimals: the lint rule `kf/no-minor-arithmetic` refuses sums on `…minor`.

- `cycle.ts`: the days of a cycle. `siblings.ts`: which child of the family this is.
- `invoice.ts`: the lines of an invoice, their totals and what to look at. `discounts.ts`: the rules, one after the other.
- `settle.ts`: how a payment and credit are spread, and what a credit note frees.
- `aging.ts` and `reminders.ts`: how late an invoice is, and which reminder is due.

## Who does what (`application/`)

- `FeePlansService`, `DiscountRulesService`, `FeeAssignmentsService`: what a child pays from when. A plan that was used is not changed for the past.
- `InvoiceCyclesService` asks for the drafts of a cycle, and `InvoiceRuns` makes them in the worker. A child has one invoice for a cycle, however often it runs. A refresh calculates the drafts again and keeps the adjustments.
- `InvoicesService` reviews, adjusts and issues. The number is given at issue, without gaps. **An issued invoice never changes**, and the database refuses it too.
- `PaymentsService`, `CreditNotesService`, `BalancesService`: a payment never changes either. What was wrong is taken back by a counter-entry. Credit is never stored: it is what the payments have left.
- `OverdueInvoices` (worker, every 15 minutes): overdue, reminders, and a late fee as a draft of its own, if the nursery charges one.
- `Withdrawals` (worker): ends the plan of a child who leaves, and calculates the drafts again.
- `InvoiceSight` and `GuardianSight` decide who sees which invoice and which payment.

The families are told by `BillingNotices` in the communication module.

## Locks

Everything that moves money of a nursery goes through `Ledger.inTurn`: one step at a time, in a
queue of the process first and then on a lock in the database, so that those who wait hold no
connection. Numbers and calculations have locks of their own in `locks.ts`. Take invoices in the
order of their ids.

## Before the beta

The billing code needs a review by a second person, and each pilot nursery does one cycle beside its
own calculation: `docs/09_Execution/17_Billing_Parallel_Run.md`.
