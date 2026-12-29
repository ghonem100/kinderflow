/**
 * Payments (KF-S6-PAY-001, -002, -003, -006, -007; BR-09). A payment never changes. A mistake
 * is taken back by a counter-entry, and both stay.
 */
import { Injectable } from '@nestjs/common';
import type { PaymentMethod } from '@kf/contracts';
import { Money } from '@kf/shared';

import type { Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { DAY_MS, dayOf, startOfDay, todayIn } from '../../../shared-kernel/time/calendar.ts';
import { UserNames } from '../../iam/index.ts';
import {
  drawFrom,
  inTurn,
  sumOf,
  type Allocation,
  type Debt,
  type Part,
} from '../domain/settle.ts';
import { CURRENCY } from '../domain/terms.ts';
import { BalancesService, type Balance } from './balances.service.ts';
import { seesAnyAmounts } from './fee-assignments.service.ts';
import { GuardianSight, staffScope } from './guardian-sight.ts';
import { ISSUED } from './invoice-sight.ts';
import { Ledger, netBy } from './ledger.ts';
import { numberOf } from './locks.ts';
import { NurseryClock } from './nursery-clock.ts';

/** The clock of a client may be a little ahead. */
const CLOCK_SKEW_MS = 5 * 60_000;

const REFERENCE = { select: { id: true, number: true } } as const;
const RECEIPT = {
  guardian: { select: { id: true, fullName: true, userId: true } },
  allocations: {
    include: {
      invoice: {
        select: {
          id: true,
          number: true,
          cycle: true,
          child: { select: { id: true, nameAr: true, nameEn: true } },
        },
      },
    },
    // As the balance lists them.
    orderBy: [{ invoice: { dueDate: 'asc' } }, { invoice: { sequence: 'asc' } }],
  },
  reverses: REFERENCE,
  reversedBy: REFERENCE,
} as const satisfies Prisma.PaymentInclude;
type PaymentRow = Prisma.PaymentGetPayload<{ include: typeof RECEIPT }>;

export interface SeenPayment extends PaymentRow {
  /** Null for a parent, who does not see who wrote it down. */
  readonly recorder: string | null;
}
export interface AllocationInput {
  readonly invoice_id: string;
  readonly amount_minor: number;
}
export interface PaymentInput {
  readonly guardian_id: string;
  readonly amount_minor: number;
  readonly currency: string;
  readonly method: PaymentMethod;
  readonly received_at: string;
  readonly reference?: string;
  readonly allocations?: readonly AllocationInput[];
}
export interface PaymentFilter {
  readonly guardianId?: string | undefined;
  readonly method?: PaymentMethod | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: Ledger,
    private readonly guardians: GuardianSight,
    private readonly balances: BalancesService,
    private readonly clock: NurseryClock,
    private readonly tripwire: CrossTenantTripwire,
    private readonly users: UserNames,
    private readonly outbox: Outbox,
    private readonly audit: AuditWriter,
  ) {}

  /** Newest first. */
  list(
    tenantId: string,
    access: Access,
    { guardianId, method, from, to }: PaymentFilter,
    { after, take }: Keyset,
  ): Promise<SeenPayment[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const { timezone } = await this.clock.settings();
      const start = (day: string, more = 0) =>
        startOfDay(timezone, new Date(dayOf(day).getTime() + more * DAY_MS));
      const rows = await this.prisma.client.payment.findMany({
        where: {
          AND: [
            scopeOf(access),
            {
              ...(guardianId !== undefined && { guardianId }),
              ...(method !== undefined && { method }),
              receivedAt: {
                ...(from !== undefined && { gte: start(from) }),
                ...(to !== undefined && { lt: start(to, 1) }),
              },
              ...(after !== null && { id: { lt: after } }),
            },
          ],
        },
        include: RECEIPT,
        orderBy: { id: 'desc' },
        take,
      });
      return this.seen(access, rows);
    });
  }

  get(tenantId: string, access: Access, id: string): Promise<SeenPayment> {
    return this.prisma.unitOfWork(tenantId, () => this.find(access, id));
  }

  /** `requestKey` names the request: the same one gets the same payment. */
  record(
    tenantId: string,
    access: Access,
    input: PaymentInput,
    requestKey: string,
  ): Promise<SeenPayment> {
    return this.ledger.inTurn(tenantId, async () => {
      const db = this.prisma.client.payment;
      const made = await db.findFirst({ where: { requestKey }, select: { id: true } });
      if (made) return this.find(access, made.id);
      const guardian = await this.guardians.find(access, input.guardian_id);
      requireAllowed(access, input);
      const amount = Money.of(input.amount_minor, CURRENCY);
      const debts = await this.ledger.debts(guardian.id);
      if (debts.length === 0)
        requireValid({
          pointer: '/guardian_id',
          code: 'no_open_invoice',
          message: 'owes nothing (BR-09)',
        });
      const parts = input.allocations
        ? await this.chosen(guardian.id, debts, input.allocations)
        : inTurn(amount, debts);
      if (partsTotal(parts).compare(amount) > 0)
        requireValid({
          pointer: '/allocations',
          code: 'more_than_amount',
          message: 'they are more than the payment',
        });
      const id = await this.write({
        guardianId: guardian.id,
        amountMinor: amount.minor,
        method: input.method,
        reference: input.reference ?? null,
        receivedAt: new Date(input.received_at),
        recordedBy: access.userId,
        requestKey,
      });
      await this.ledger.add(
        parts.map((part) => ({ ...part, paymentId: id })),
        { initial: true },
      );
      await this.outbox.publish('PaymentRecorded', { payment_id: id, guardian_id: guardian.id });
      return this.audited(access, id);
    });
  }

  /** The counter-entry. Every invoice that the payment covered is open again. */
  reverse(
    tenantId: string,
    access: Access,
    id: string,
    reason: string,
    requestKey: string,
  ): Promise<SeenPayment> {
    return this.ledger.inTurn(tenantId, async () => {
      const made = await this.prisma.client.payment.findFirst({
        where: { requestKey },
        select: { id: true },
      });
      if (made) return this.find(access, made.id);
      const payment = await this.find(access, id);
      // The reception takes cash. Giving it back is not theirs.
      access.requireTenant();
      if (payment.reversesId !== null || payment.reversedBy !== null)
        throw new AppError('STATE_TRANSITION_INVALID');
      await this.ledger.add(
        netBy(payment.allocations, ({ invoiceId }) => invoiceId).map(([invoiceId, amount]) => ({
          paymentId: id,
          invoiceId,
          amount: amount.negated(),
        })),
      );
      const counter = await this.write({
        guardianId: payment.guardianId,
        amountMinor: Money.of(payment.amountMinor, CURRENCY).negated().minor,
        method: payment.method,
        reference: payment.reference,
        receivedAt: new Date(),
        recordedBy: access.userId,
        reversesId: id,
        reason,
        requestKey,
      });
      return this.audited(access, counter);
    });
  }

  /** Uses what the guardian has for what they owe. The oldest payment is used first. */
  applyCredit(
    tenantId: string,
    access: Access,
    guardianId: string,
    wanted: readonly AllocationInput[] | undefined,
  ): Promise<Balance> {
    return this.ledger.inTurn(tenantId, async () => {
      const guardian = await this.guardians.find(access, guardianId);
      access.requireTenant();
      const sources = await this.ledger.credit(guardianId);
      const credit = sumOf(
        sources.map(({ left }) => left),
        CURRENCY,
      );
      const debts = await this.ledger.debts(guardianId);
      const wrong = (pointer: string, code: string, message: string) =>
        requireValid({ pointer, code, message });
      if (debts.length === 0) wrong('', 'no_open_invoice', 'owes nothing');
      const parts = wanted ? await this.chosen(guardianId, debts, wanted) : inTurn(credit, debts);
      if (credit.isZero || partsTotal(parts).compare(credit) > 0)
        wrong(wanted ? '/allocations' : '', 'not_enough_credit', 'there is not so much credit');
      const allocations = drawFrom(sources, parts);
      await this.ledger.add(allocations);
      const after = { applied: allocations.map(traceOf) };
      await this.audit.write({
        action: 'SEC-FIN-002',
        entityType: 'guardians',
        entityId: guardianId,
        after,
        recordValues: ['applied'],
      });
      return this.balances.read(guardian);
    });
  }

  /** What the caller chose, each of them an invoice that this guardian may pay. */
  private async chosen(
    guardianId: string,
    debts: readonly Debt[],
    wanted: readonly AllocationInput[],
  ): Promise<Part[]> {
    const balances = new Map(debts.map(({ invoiceId, balance }) => [invoiceId, balance]));
    const parts: Part[] = [];
    for (const [index, { invoice_id: invoiceId, amount_minor: minor }] of wanted.entries()) {
      const amount = Money.of(minor, CURRENCY);
      const balance = balances.get(invoiceId) ?? (await this.settled(guardianId, invoiceId));
      if (amount.compare(balance) > 0)
        throw new AppError('ALLOCATION_EXCEEDS_BALANCE', {
          errors: [
            {
              pointer: `/allocations/${index}/amount_minor`,
              code: 'exceeds_balance',
              message: `${balance.minor} is open`,
            },
          ],
        });
      parts.push({ invoiceId, amount });
    }
    return parts;
  }

  /** Zero for an invoice of this family that has nothing open. */
  private async settled(guardianId: string, id: string): Promise<Money> {
    const known = await this.prisma.client.invoice.count({
      where: { ...ISSUED, id, child: { guardians: { some: { guardianId } } } },
    });
    if (known === 0) throw await this.tripwire.notFound('invoices', id);
    return Money.zero(CURRENCY);
  }

  private async write(
    data: Omit<Prisma.PaymentUncheckedCreateInput, 'tenantId' | 'number' | 'sequence' | 'currency'>,
  ): Promise<string> {
    const db = this.prisma.client.payment;
    const { _max: last } = await db.aggregate({ _max: { sequence: true } });
    const sequence = (last.sequence ?? 0) + 1;
    const { id: tenantId, timezone } = await this.tenant();
    const { id } = await db.create({
      data: {
        ...data,
        tenantId,
        currency: CURRENCY,
        sequence,
        number: numberOf('REC', todayIn(timezone), sequence),
      },
      select: { id: true },
    });
    return id;
  }

  private async tenant(): Promise<{ readonly id: string; readonly timezone: string }> {
    const { tenantId: id, timezone } = await this.clock.settings();
    return { id, timezone };
  }

  private async find(access: Access, id: string): Promise<SeenPayment> {
    const db = this.prisma.client.payment;
    const row = await db.findFirst({
      where: { AND: [{ id }, scopeOf(access)] },
      include: RECEIPT,
    });
    if (row) return (await this.seen(access, [row]))[0]!;
    throw (await db.count({ where: { id } })) > 0
      ? await this.tripwire.outOfScope('payments', id)
      : await this.tripwire.notFound('payments', id);
  }

  private async seen(access: Access, rows: readonly PaymentRow[]): Promise<SeenPayment[]> {
    const isStaff = access.tenant || access.branchIds.length > 0;
    const names = isStaff
      ? await this.users.of(rows.map(({ recordedBy }) => recordedBy))
      : new Map<string, string>();
    const isOwn = ({ guardian }: PaymentRow) =>
      access.parentUserId !== null && guardian.userId === access.parentUserId;
    return rows.map((row) => ({
      ...row,
      recorder: isStaff && !isOwn(row) ? (names.get(row.recordedBy) ?? '') : null,
    }));
  }

  private async audited(access: Access, id: string): Promise<SeenPayment> {
    const row = await this.find(access, id);
    const after = {
      number: row.number,
      guardian_id: row.guardianId,
      amount_minor: row.amountMinor,
      currency: row.currency,
      method: row.method,
      received_at: row.receivedAt.toISOString(),
      reverses: row.reverses?.number ?? null,
      reason: row.reason,
      allocations: row.allocations.map(({ paymentId, invoiceId, amountMinor }) => ({
        payment_id: paymentId,
        invoice_id: invoiceId,
        amount_minor: amountMinor,
      })),
    };
    await this.audit.write({
      action: 'SEC-FIN-002',
      entityType: 'payments',
      entityId: id,
      after,
      recordValues: Object.keys(after),
    });
    return row;
  }
}

const partsTotal = (parts: readonly Part[]): Money =>
  sumOf(
    parts.map(({ amount }) => amount),
    CURRENCY,
  );

const traceOf = ({ paymentId, invoiceId, amount }: Allocation) => ({
  payment_id: paymentId,
  invoice_id: invoiceId,
  amount_minor: amount.minor,
});

/** RBAC §3: the reception sees cash receipts, and a parent their own payments. */
function scopeOf(access: Access): Prisma.PaymentWhereInput {
  if (access.tenant) return {};
  return {
    OR: [
      {
        guardian: staffScope(access),
        ...(!seesAnyAmounts(access) && { method: 'CASH' as const }),
      },
      ...(access.parentUserId === null
        ? []
        : [{ guardian: { userId: access.parentUserId, deletedAt: null } }]),
    ],
  };
}

function requireAllowed(access: Access, input: PaymentInput): void {
  if (!access.tenant && input.method !== 'CASH')
    requireValid({ pointer: '/method', code: 'cash_only', message: 'the reception takes cash' });
  if (input.currency !== CURRENCY)
    requireValid({ pointer: '/currency', code: 'other_currency', message: `must be ${CURRENCY}` });
  if (new Date(input.received_at).getTime() > Date.now() + CLOCK_SKEW_MS)
    requireValid({ pointer: '/received_at', code: 'in_future', message: 'is in the future' });
}
