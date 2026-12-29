/** Rows to the bodies `@kf/contracts` describes. A field missing here does not compile. */
import type { components, InvoiceFlag } from '@kf/contracts';

import type { CreditNote, InvoiceLine, InvoiceRun } from '../../../generated/prisma/client.ts';
import { isoDay } from '../../../shared-kernel/time/calendar.ts';
import type { Aging } from '../application/aging.service.ts';
import type { CycleState } from '../application/invoice-cycles.service.ts';
import type { IssueResult, SeenInvoice, SeenSummary } from '../application/invoices.service.ts';
import type { Snapshot } from '../domain/invoice.ts';
import { CURRENCY } from '../domain/terms.ts';
import { nameOf } from './plan-views.ts';

type Schemas = components['schemas'];
interface Named {
  readonly id: string;
  readonly nameAr: string;
  readonly nameEn: string;
}

export const childView = (child: Named): Schemas['ChildReference'] => ({
  id: child.id,
  name: nameOf(child),
});

/** FL-03. The reception gets no draft, so there is a number and a date. */
const statusView = (row: SeenSummary | SeenInvoice): Schemas['InvoiceStatusView'] => ({
  id: row.id,
  view: 'status',
  number: row.number!,
  status: row.status,
  due_date: isoDay(row.dueDate!),
  currency: row.currency,
  total_minor: row.totalMinor,
  balance_minor: row.balanceMinor,
});

const common = (row: SeenSummary | SeenInvoice, view: 'full' | 'family') => ({
  id: row.id,
  view,
  kind: row.kind,
  number: row.number,
  status: row.status,
  child: childView(row.child),
  branch_id: row.branchId,
  cycle: row.cycle,
  issued_at: row.issuedAt?.toISOString() ?? null,
  due_date: row.dueDate && isoDay(row.dueDate),
  overdue_days: row.overdueDays,
  currency: row.currency,
  total_minor: row.totalMinor,
  paid_minor: row.paidMinor,
  credited_minor: row.creditedMinor,
  balance_minor: row.balanceMinor,
  flags: view === 'full' ? (row.flags as InvoiceFlag[]) : [],
  needs_discount_approval: row.needsApproval,
  version: row.version,
});

export const invoiceListView = (row: SeenSummary): Schemas['InvoiceListItem'] =>
  row.sight === 'status' ? statusView(row) : common(row, row.sight);

const lineView = (row: InvoiceLine, forStaff: boolean): Schemas['InvoiceLine'] => ({
  id: row.id,
  type: row.type,
  description: { ar: row.descriptionAr, en: row.descriptionEn },
  amount_minor: row.amountMinor,
  reason: forStaff ? row.reason : null,
  snapshot: row.snapshot as unknown as Snapshot | null,
});

export const creditNoteView = (
  row: CreditNote,
  invoice: { readonly id: string; readonly number: string | null; readonly child: Named },
  /** Null for a parent, who does not see who did it. */
  names: ReadonlyMap<string, string> | null,
): Schemas['CreditNote'] => {
  const person = (id: string | null) =>
    names === null || id === null ? null : { id, display_name: names.get(id) ?? '' };
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    invoice: { id: invoice.id, number: invoice.number!, child: childView(invoice.child) },
    currency: row.currency,
    amount_minor: row.amountMinor,
    reason: row.reason,
    created_at: row.createdAt.toISOString(),
    created_by: person(row.createdBy),
    decided_at: row.decidedAt?.toISOString() ?? null,
    decided_by: person(row.decidedBy),
    decision_note: row.decisionNote,
  };
};

/** What each payment covers after everything that was taken back. */
function paymentsOf(row: SeenInvoice): Schemas['InvoicePayment'][] {
  const own = new Set(row.child.guardians.map(({ guardianId }) => guardianId));
  const covers = new Map<string, number>();
  for (const { paymentId, amountMinor: part } of row.allocations)
    covers.set(paymentId, (covers.get(paymentId) ?? 0) + part);
  const payments = new Map(row.allocations.map(({ paymentId, payment }) => [paymentId, payment]));
  return [...payments]
    .filter(([id]) => covers.get(id) !== 0)
    .sort(([, a], [, b]) => a.receivedAt.getTime() - b.receivedAt.getTime())
    .map(([id, { number, receivedAt, guardianId }]) => {
      const shows = row.sight === 'full' || own.has(guardianId);
      return {
        payment_id: shows ? id : null,
        number: shows ? number : null,
        received_at: shows ? receivedAt.toISOString() : null,
        amount_minor: covers.get(id)!,
      };
    });
}

export function invoiceView(row: SeenInvoice): Schemas['Invoice'] {
  if (row.sight === 'status') return statusView(row);
  const isFull = row.sight === 'full';
  const { lateFeeFor } = row;
  return {
    ...common(row, row.sight),
    period: { from: isoDay(row.periodFrom), to: isoDay(row.periodTo) },
    subtotal_minor: row.subtotalMinor,
    discount_minor: row.discountMinor,
    adjustment_minor: row.adjustmentMinor,
    lines: row.lines.map((line) => lineView(line, isFull)),
    payments: paymentsOf(row),
    credit_notes: row.creditNotes
      .filter(({ status }) => isFull || status === 'APPROVED')
      .map((note) => creditNoteView(note, row, isFull ? row.names : null)),
    late_fee_for: lateFeeFor && { id: lateFeeFor.id, number: lateFeeFor.number! },
  };
}

export const issueView = ({ id, number, code }: IssueResult): Schemas['InvoiceIssueResult'] => ({
  id,
  result: code === null ? 'ISSUED' : 'FAILED',
  number,
  code,
});

export const runView = (row: InvoiceRun): Schemas['InvoiceRun'] => ({
  id: row.id,
  cycle: row.cycle,
  branch_id: row.branchId,
  refresh_drafts: row.refreshDrafts,
  status: row.status,
  total: row.total,
  done: row.done,
  created: row.created,
  refreshed: row.refreshed,
  kept: row.kept,
  missing_assignment: row.missingAssignment,
  failed: row.failed,
  requested_at: row.createdAt.toISOString(),
  finished_at: row.finishedAt?.toISOString() ?? null,
});

const sumView = ({ count, totalMinor }: CycleState['drafts']): Schemas['InvoiceCount'] => ({
  count,
  currency: CURRENCY,
  total_minor: totalMinor,
});

export const cycleView = (state: CycleState): Schemas['InvoiceCycle'] => ({
  cycle: state.cycle.month,
  branch_id: state.branchId,
  period: { from: isoDay(state.cycle.from), to: isoDay(state.cycle.to) },
  children: state.children,
  to_create: state.toCreate,
  drafts: sumView(state.drafts),
  issued: sumView(state.issued),
  waiting_for_approval: state.waitingForApproval,
  missing_assignment: state.missing.map(childView),
  latest_run: state.latestRun && runView(state.latestRun),
});

export const agingView = (aging: Aging): Schemas['InvoiceAging'] => ({
  as_of: isoDay(aging.asOf),
  branch_id: aging.branchId,
  currency: CURRENCY,
  buckets: aging.buckets.map(({ bucket, invoices, balance }) => ({
    bucket,
    invoices,
    balance_minor: balance.minor,
  })),
  total_minor: aging.total.minor,
  overdue_minor: aging.overdue.minor,
});
