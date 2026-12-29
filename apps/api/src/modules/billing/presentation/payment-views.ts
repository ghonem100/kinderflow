/** Rows to the bodies `@kf/contracts` describes. A field missing here does not compile. */
import type { components } from '@kf/contracts';
import { Money } from '@kf/shared';

import { isoDay } from '../../../shared-kernel/time/calendar.ts';
import type { Balance } from '../application/balances.service.ts';
import type { SeenCreditNote } from '../application/credit-notes.service.ts';
import { netBy, netOf } from '../application/ledger.ts';
import type { SeenPayment } from '../application/payments.service.ts';
import { CURRENCY } from '../domain/terms.ts';
import { childView, creditNoteView } from './invoice-views.ts';

type Schemas = components['schemas'];

/** A receipt: what it covers now, and not each entry on the way there. */
export function paymentView(row: SeenPayment): Schemas['Payment'] {
  const stands = row.reverses === null && row.reversedBy === null;
  const invoices = new Map(row.allocations.map(({ invoice }) => [invoice.id, invoice]));
  return {
    id: row.id,
    number: row.number,
    guardian: { id: row.guardian.id, name: row.guardian.fullName },
    currency: row.currency,
    amount_minor: row.amountMinor,
    method: row.method,
    reference: row.reference,
    received_at: row.receivedAt.toISOString(),
    recorded_at: row.createdAt.toISOString(),
    recorded_by: row.recorder === null ? null : { id: row.recordedBy, display_name: row.recorder },
    allocations: netBy(row.allocations, ({ invoiceId }) => invoiceId).map(([id, amount]) => {
      const invoice = invoices.get(id)!;
      return {
        invoice_id: id,
        invoice_number: invoice.number!,
        child: childView(invoice.child),
        cycle: invoice.cycle,
        amount_minor: amount.minor,
      };
    }),
    unallocated_minor: stands
      ? Money.of(row.amountMinor, CURRENCY).minus(netOf(row.allocations, CURRENCY)).minor
      : 0,
    reverses: row.reverses,
    reversed_by: row.reversedBy,
    reason: row.reason,
  };
}

export const balanceView = ({
  guardian,
  owed,
  overdue,
  credit,
  openInvoices,
  settings: { paymentInstructionsAr: ar, paymentInstructionsEn: en },
}: Balance): Schemas['GuardianBalance'] => ({
  guardian: { id: guardian.id, name: guardian.fullName },
  currency: CURRENCY,
  owed_minor: owed.minor,
  overdue_minor: overdue.minor,
  credit_minor: credit.minor,
  balance_minor: owed.minus(credit).minor,
  next_due_date: openInvoices[0] ? isoDay(openInvoices[0].dueDate!) : null,
  open_invoices: openInvoices.map((row) => ({
    id: row.id,
    number: row.number!,
    status: row.status,
    child: childView(row.child),
    cycle: row.cycle,
    due_date: isoDay(row.dueDate!),
    total_minor: row.totalMinor,
    balance_minor: row.balanceMinor,
  })),
  payment_instructions: ar === null || en === null ? null : { ar, en },
});

export const noteView = (row: SeenCreditNote): Schemas['CreditNote'] =>
  creditNoteView(row, row.invoice, row.names);
