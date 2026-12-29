/**
 * Credit notes (KF-S6-PAY-004; BR-08). An issued invoice is never corrected: the accountant
 * asks for a credit note, and it counts once an owner approves it.
 */
import { Injectable } from '@nestjs/common';
import type { CreditNoteStatus } from '@kf/contracts';
import { Money } from '@kf/shared';

import type { CreditNote, Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { UserNames } from '../../iam/index.ts';
import { release } from '../domain/settle.ts';
import { CURRENCY } from '../domain/terms.ts';
import { Ledger } from './ledger.ts';
import { lockInvoices, lockNumbers, numberOf } from './locks.ts';
import { NurseryClock } from './nursery-clock.ts';

const WITH_INVOICE = {
  invoice: { include: { child: { select: { id: true, nameAr: true, nameEn: true } } } },
} as const satisfies Prisma.CreditNoteInclude;
type NoteRow = Prisma.CreditNoteGetPayload<{ include: typeof WITH_INVOICE }>;
export type SeenCreditNote = NoteRow & { readonly names: ReadonlyMap<string, string> };

export interface CreditNoteInput {
  readonly invoice_id: string;
  readonly amount_minor: number;
  readonly reason: string;
}

@Injectable()
export class CreditNotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: Ledger,
    private readonly clock: NurseryClock,
    private readonly tripwire: CrossTenantTripwire,
    private readonly users: UserNames,
    private readonly outbox: Outbox,
    private readonly audit: AuditWriter,
  ) {}

  /** Newest first. Nothing for a branch or a parent, who find them with their invoice. */
  list(
    tenantId: string,
    access: Access,
    filter: {
      readonly status?: CreditNoteStatus | undefined;
      readonly invoiceId?: string | undefined;
    },
    { after, take }: Keyset,
  ): Promise<SeenCreditNote[]> {
    if (!access.tenant) return Promise.resolve([]);
    return this.prisma.unitOfWork(tenantId, async () =>
      this.seen(
        await this.prisma.client.creditNote.findMany({
          where: {
            ...(filter.status !== undefined && { status: filter.status }),
            ...(filter.invoiceId !== undefined && { invoiceId: filter.invoiceId }),
            ...(after !== null && { id: { lt: after } }),
          },
          include: WITH_INVOICE,
          orderBy: { id: 'desc' },
          take,
        }),
      ),
    );
  }

  request(
    tenantId: string,
    access: Access,
    input: CreditNoteInput,
    requestKey: string,
  ): Promise<SeenCreditNote> {
    return this.ledger.inTurn(tenantId, async () => {
      const db = this.prisma.client;
      const made = await db.creditNote.findFirst({ where: { requestKey } });
      if (made) return this.find(made.id);
      const { invoice_id: invoiceId } = input;
      const invoice = await db.invoice.findFirst({ where: { id: invoiceId } });
      if (!invoice) throw await this.tripwire.notFound('invoices', invoiceId);
      if (invoice.status === 'DRAFT')
        requireValid({ pointer: '/invoice_id', code: 'not_issued', message: 'is a draft' });
      requireRoom(input.amount_minor, invoice, '/amount_minor');
      const { id } = await db.creditNote.create({
        data: {
          tenantId,
          invoiceId,
          currency: CURRENCY,
          amountMinor: input.amount_minor,
          reason: input.reason,
          createdBy: access.userId,
          requestKey,
        },
      });
      return this.audited(null, await this.find(id));
    });
  }

  /**
   * It lowers what the invoice asks for. When more than that was paid, the rest is free
   * again and becomes credit of whoever paid last.
   */
  approve(tenantId: string, access: Access, id: string): Promise<SeenCreditNote> {
    return this.ledger.inTurn(tenantId, async () => {
      await lockNumbers('credit_notes');
      const before = await this.pending(id);
      const { invoiceId } = before;
      await lockInvoices([invoiceId]);
      const invoice = await this.prisma.client.invoice.findFirstOrThrow({
        where: { id: invoiceId },
      });
      requireRoom(before.amountMinor, invoice, '');
      const allowed = Money.of(invoice.totalMinor, CURRENCY)
        .minus(Money.of(invoice.creditedMinor, CURRENCY))
        .minus(Money.of(before.amountMinor, CURRENCY));
      const freed = release(await this.ledger.covering(invoiceId), allowed);
      await this.ledger.add(
        freed.map(({ paymentId, left }) => ({ paymentId, invoiceId, amount: left.negated() })),
      );
      const db = this.prisma.client.creditNote;
      const { _max: last } = await db.aggregate({ _max: { sequence: true } });
      const sequence = (last.sequence ?? 0) + 1;
      await db.updateMany({
        where: { id },
        data: {
          status: 'APPROVED',
          sequence,
          number: numberOf('CN', await this.clock.today(), sequence),
          decidedAt: new Date(),
          decidedBy: access.userId,
        },
      });
      await this.outbox.publish('CreditIssued', {
        credit_note_id: id,
        invoice_id: invoiceId,
        child_id: invoice.childId,
        branch_id: invoice.branchId,
      });
      return this.audited(before, await this.find(id));
    });
  }

  reject(tenantId: string, access: Access, id: string, note: string): Promise<SeenCreditNote> {
    return this.ledger.inTurn(tenantId, async () => {
      const before = await this.pending(id);
      await this.prisma.client.creditNote.updateMany({
        where: { id },
        data: {
          status: 'REJECTED',
          decidedAt: new Date(),
          decidedBy: access.userId,
          decisionNote: note,
        },
      });
      return this.audited(before, await this.find(id));
    });
  }

  private async pending(id: string): Promise<SeenCreditNote> {
    const note = await this.find(id);
    if (note.status !== 'PENDING') throw new AppError('STATE_TRANSITION_INVALID');
    return note;
  }

  private async find(id: string): Promise<SeenCreditNote> {
    const row = await this.prisma.client.creditNote.findFirst({
      where: { id },
      include: WITH_INVOICE,
    });
    if (!row) throw await this.tripwire.notFound('credit_notes', id);
    return (await this.seen([row]))[0]!;
  }

  private async seen(rows: readonly NoteRow[]): Promise<SeenCreditNote[]> {
    const names = await this.users.of(
      rows.flatMap(({ createdBy, decidedBy }) =>
        decidedBy === null ? [createdBy] : [createdBy, decidedBy],
      ),
    );
    return rows.map((row) => ({ ...row, names }));
  }

  private async audited(before: CreditNote | null, row: SeenCreditNote): Promise<SeenCreditNote> {
    const after = trace(row);
    await this.audit.write({
      action: 'SEC-FIN-002',
      entityType: 'credit_notes',
      entityId: row.id,
      branchId: row.invoice.branchId,
      ...(before && { before: trace(before) }),
      after,
      recordValues: Object.keys(after),
    });
    return row;
  }
}

/** All credit notes together are at most the whole invoice. */
function requireRoom(
  minor: number,
  invoice: { readonly totalMinor: number; readonly creditedMinor: number },
  pointer: string,
): void {
  const room = Money.of(invoice.totalMinor, CURRENCY).minus(
    Money.of(invoice.creditedMinor, CURRENCY),
  );
  if (Money.of(minor, CURRENCY).compare(room) > 0)
    requireValid({
      pointer,
      code: 'more_than_invoice',
      message: `at most ${room.minor} can be credited`,
    });
}

const trace = (row: CreditNote) => ({
  number: row.number,
  status: row.status,
  invoice_id: row.invoiceId,
  amount_minor: row.amountMinor,
  reason: row.reason,
  decision_note: row.decisionNote,
});
