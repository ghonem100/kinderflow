/**
 * Invoices: reading them, adjusting a draft, and issuing it (KF-S6-BILL-007, -008, -011).
 * An issued invoice never changes (BR-08); the database holds that too.
 */
import { Injectable } from '@nestjs/common';
import type { InvoiceFlag, InvoiceStatus, OverdueBucket } from '@kf/contracts';
import { Money } from '@kf/shared';

import type { Invoice, Prisma } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid, requireVersion } from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { DAY_MS } from '../../../shared-kernel/time/calendar.ts';
import { UserNames } from '../../iam/index.ts';
import { daysSince, dueIn } from '../domain/aging.ts';
import { totalsOf, type Line } from '../domain/invoice.ts';
import {
  fullScope,
  invoiceScope,
  ISSUED,
  OPEN,
  ownLink,
  sightOf,
  type InvoiceSight,
} from './invoice-sight.ts';
import {
  currencyOf,
  InvoiceStore,
  linesOfRow,
  needsApproval,
  WAITS_FOR_OWNER,
  WITH_LINES,
  type DraftRow,
} from './invoice-store.ts';
import { lockInvoices, lockNumbers, nameKey, numberOf } from './locks.ts';
import { NurseryClock } from './nursery-clock.ts';

/** A sum of the largest adjustments must still fit the database. */
const MAX_TOTAL_MINOR = 2_000_000_000;

const CHILD_NAME = { id: true, nameAr: true, nameEn: true } as const;
const summary = (access: Access) =>
  ({
    child: {
      select: {
        ...CHILD_NAME,
        guardians: { where: ownLink(access), select: { guardianId: true } },
      },
    },
    lines: { where: WAITS_FOR_OWNER.lines.some, select: { id: true }, take: 1 },
  }) satisfies Prisma.InvoiceInclude;
const detail = (access: Access) =>
  ({
    ...summary(access),
    ...WITH_LINES,
    allocations: {
      include: { payment: { select: { number: true, receivedAt: true, guardianId: true } } },
    },
    creditNotes: { orderBy: { id: 'asc' } },
    lateFeeFor: { select: { id: true, number: true } },
  }) satisfies Prisma.InvoiceInclude;

type SummaryRow = Prisma.InvoiceGetPayload<{ include: ReturnType<typeof summary> }>;
type DetailRow = Prisma.InvoiceGetPayload<{ include: ReturnType<typeof detail> }>;

interface Seen {
  readonly sight: InvoiceSight;
  /** Null when nothing is overdue. */
  readonly overdueDays: number | null;
  readonly needsApproval: boolean;
}
export type SeenSummary = SummaryRow & Seen;
export type SeenInvoice = DetailRow & Seen & { readonly names: ReadonlyMap<string, string> };

export interface InvoiceFilter {
  readonly status?: readonly InvoiceStatus[] | undefined;
  readonly open?: boolean | undefined;
  readonly cycle?: string | undefined;
  readonly branchId?: string | undefined;
  readonly childId?: string | undefined;
  readonly guardianId?: string | undefined;
  readonly overdueBucket?: OverdueBucket | undefined;
  readonly flag?: InvoiceFlag | undefined;
  readonly needsApproval?: boolean | undefined;
  readonly q?: string | undefined;
}
export interface AdjustmentInput {
  readonly description: { readonly ar: string; readonly en: string };
  readonly amount_minor: number;
  readonly reason: string;
}
interface Wanted {
  readonly id: string;
  readonly version: number;
}
export interface IssueResult {
  readonly id: string;
  readonly number: string | null;
  /** Null when it is issued. */
  readonly code: 'RESOURCE_NOT_FOUND' | 'VERSION_CONFLICT' | 'discount_not_approved' | null;
}

@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tripwire: CrossTenantTripwire,
    private readonly store: InvoiceStore,
    private readonly clock: NurseryClock,
    private readonly outbox: Outbox,
    private readonly users: UserNames,
  ) {}

  /** Newest first. */
  list(
    tenantId: string,
    access: Access,
    filter: InvoiceFilter,
    { after, take }: Keyset,
  ): Promise<SeenSummary[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const today = await this.clock.today();
      const rows = await this.prisma.client.invoice.findMany({
        where: {
          AND: [
            invoiceScope(access),
            ...(await whereOf(access, filter, today)),
            ...(after === null ? [] : [{ id: { lt: after } }]),
          ],
        },
        include: summary(access),
        orderBy: { id: 'desc' },
        take,
      });
      return rows.map((row) => ({
        ...row,
        ...seen(access, row, today),
        needsApproval:
          row.status === 'DRAFT' && row.discountApprovedAt === null && row.lines.length > 0,
      }));
    });
  }

  get(tenantId: string, access: Access, id: string): Promise<SeenInvoice> {
    return this.prisma.unitOfWork(tenantId, () => this.find(access, id));
  }

  /** BR-06: the whole list of what was written by hand, each with a reason. */
  adjust(
    tenantId: string,
    access: Access,
    { id, version }: Wanted,
    adjustments: readonly AdjustmentInput[],
  ): Promise<SeenInvoice> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.draft(access, id, version);
      const currency = currencyOf(before);
      const lines: Line[] = [
        ...linesOfRow(before).filter(({ type }) => type !== 'ADJUSTMENT'),
        ...adjustments.map((it) => ({
          type: 'ADJUSTMENT' as const,
          description: { ar: it.description.ar, en: it.description.en },
          amount: Money.of(it.amount_minor, currency),
          reason: it.reason,
          componentId: null,
          snapshot: null,
        })),
      ];
      const { total } = totalsOf(lines, currency);
      const wrong = (code: string, message: string) =>
        requireValid({ pointer: '/adjustments', code, message });
      if (total.isNegative) wrong('below_zero', 'they take off more than there is');
      if (total.compare(Money.of(MAX_TOTAL_MINOR, currency)) > 0)
        wrong('too_high', 'the total is too high');
      const previous =
        before.kind === 'CYCLE'
          ? ((await this.store.previous([before.childId], before.cycle)).get(before.childId) ??
            null)
          : null;
      await this.store.replace(before, lines, { previous, action: 'INVOICE-UPDATED' });
      return this.find(access, id);
    });
  }

  discard(tenantId: string, access: Access, { id, version }: Wanted): Promise<void> {
    return this.prisma.unitOfWork(tenantId, async () =>
      this.store.remove(await this.draft(access, id, version)),
    );
  }

  /** BR-07. */
  approveDiscount(tenantId: string, access: Access, { id, version }: Wanted): Promise<SeenInvoice> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.draft(access, id, version);
      if (!needsApproval(before)) throw new AppError('STATE_TRANSITION_INVALID');
      await this.store.write(before, {
        discountApprovedAt: new Date(),
        discountApprovedBy: access.userId,
      });
      await this.store.audited('SEC-FIN-001', before, await this.store.read(id));
      return this.find(access, id);
    });
  }

  issue(tenantId: string, access: Access, wanted: Wanted): Promise<SeenInvoice> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const [result] = await this.issueAll(access, [wanted]);
      const { code } = result!;
      if (code === 'RESOURCE_NOT_FOUND') throw await this.tripwire.notFound('invoices', wanted.id);
      if (code === 'VERSION_CONFLICT') throw new AppError('VERSION_CONFLICT');
      if (code !== null)
        requireValid({ pointer: '/', code, message: 'a manual discount waits for the owner' });
      return this.find(access, wanted.id);
    });
  }

  /** Those that can be are issued, in this order. The others say why not. */
  issueBatch(tenantId: string, access: Access, wanted: readonly Wanted[]): Promise<IssueResult[]> {
    return this.prisma.unitOfWork(tenantId, () => this.issueAll(access, wanted));
  }

  private async issueAll(access: Access, wanted: readonly Wanted[]): Promise<IssueResult[]> {
    const db = this.prisma.client.invoice;
    const ids = wanted.map(({ id }) => id);
    // The numbers first, always, so that two who issue at once wait and do not lock each other.
    await lockNumbers('invoices');
    await lockInvoices(ids);
    const rows = await db.findMany({
      where: { AND: [{ id: { in: ids } }, invoiceScope(access)] },
      include: WITH_LINES,
    });
    const { billingDueDays } = await this.clock.settings();
    const today = await this.clock.today();
    const dueDate = new Date(today.getTime() + billingDueDays * DAY_MS);
    const last = await db.aggregate({ _max: { sequence: true } });
    let sequence = last._max.sequence ?? 0;
    const results: IssueResult[] = [];
    for (const { id, version } of wanted) {
      const row = rows.find((it) => it.id === id);
      const code = refusal(row, version);
      if (row === undefined || code !== null) results.push({ id, number: null, code });
      else if (row.status !== 'DRAFT') results.push({ id, number: row.number, code: null });
      else {
        sequence += 1;
        const number = numberOf('INV', today, sequence);
        await this.store.write(row, {
          status: 'ISSUED',
          number,
          sequence,
          issuedAt: new Date(),
          issuedBy: access.userId,
          dueDate,
        });
        await this.store.audited('SEC-FIN-001', row, {
          ...row,
          status: 'ISSUED',
          number,
          version: row.version + 1,
        });
        await this.outbox.publish('InvoiceIssued', {
          invoice_id: id,
          child_id: row.childId,
          branch_id: row.branchId,
        });
        results.push({ id, number, code: null });
      }
    }
    return results;
  }

  /** Inside a unit of work, locked until it ends. */
  private async draft(access: Access, id: string, version: number): Promise<DraftRow> {
    await lockInvoices([id]);
    const row = await this.prisma.client.invoice.findFirst({
      where: { AND: [{ id }, invoiceScope(access)] },
      include: WITH_LINES,
    });
    if (!row) throw await this.missing(id);
    if (row.status !== 'DRAFT') throw new AppError('INVOICE_IMMUTABLE');
    requireVersion(row, version);
    return row;
  }

  private async find(access: Access, id: string): Promise<SeenInvoice> {
    const row = await this.prisma.client.invoice.findFirst({
      where: { AND: [{ id }, invoiceScope(access)] },
      include: detail(access),
    });
    if (!row) throw await this.missing(id);
    const people = row.creditNotes.flatMap(({ createdBy, decidedBy }) =>
      decidedBy === null ? [createdBy] : [createdBy, decidedBy],
    );
    return {
      ...row,
      ...seen(access, row, await this.clock.today()),
      needsApproval: row.status === 'DRAFT' && needsApproval(row),
      names: people.length > 0 ? await this.users.of(people) : new Map(),
    };
  }

  /** Out of reach is answered like missing. */
  private async missing(id: string): Promise<AppError> {
    const exists = await this.prisma.client.invoice.count({ where: { id } });
    return exists > 0
      ? this.tripwire.outOfScope('invoices', id)
      : this.tripwire.notFound('invoices', id);
  }
}

function refusal(row: DraftRow | undefined, version: number): IssueResult['code'] {
  if (row === undefined) return 'RESOURCE_NOT_FOUND';
  // Again for one that is issued: the answer to the first request may have been lost.
  if (row.status !== 'DRAFT') return null;
  if (row.version !== version) return 'VERSION_CONFLICT';
  return needsApproval(row) ? 'discount_not_approved' : null;
}

const isOpen = ({ status, balanceMinor }: Pick<Invoice, 'status' | 'balanceMinor'>): boolean =>
  status !== 'DRAFT' && balanceMinor > 0;

/** By the calendar, and not by when the job that marks them has run. */
export function overdueDaysOf(
  row: Pick<Invoice, 'status' | 'balanceMinor' | 'dueDate'>,
  today: Date,
): number | null {
  const days = isOpen(row) ? daysSince(row.dueDate!, today) : 0;
  return days > 0 ? days : null;
}

const seen = (
  access: Access,
  row: Pick<Invoice, 'status' | 'balanceMinor' | 'dueDate' | 'branchId'> & {
    readonly child: { readonly guardians: readonly unknown[] };
  },
  today: Date,
) => ({ sight: sightOf(access, row), overdueDays: overdueDaysOf(row, today) });

async function whereOf(
  access: Access,
  filter: InvoiceFilter,
  today: Date,
): Promise<Prisma.InvoiceWhereInput[]> {
  const where: Prisma.InvoiceWhereInput[] = [];
  const { status, open, cycle, branchId, childId, guardianId, overdueBucket, flag, q } = filter;
  if (status) where.push({ status: { in: [...status] } });
  if (open !== undefined) where.push(open ? OPEN : { NOT: OPEN });
  if (cycle !== undefined) where.push({ cycle });
  if (branchId !== undefined) where.push({ branchId });
  if (childId !== undefined) where.push({ childId });
  if (guardianId !== undefined) where.push({ child: { guardians: { some: { guardianId } } } });
  if (overdueBucket !== undefined) {
    const { after, until } = dueIn(overdueBucket, today);
    where.push(OPEN, {
      dueDate: { ...(after && { gt: after }), ...(until && { lte: until }) },
    });
  }
  // What to look at before issuing, which only those who may read drafts do.
  if (flag !== undefined) where.push({ status: 'DRAFT', flags: { has: flag } });
  if (filter.needsApproval !== undefined)
    where.push(filter.needsApproval ? WAITS_FOR_OWNER : { NOT: WAITS_FOR_OWNER });
  if (q !== undefined) {
    const key = await nameKey(q);
    const names = [{ searchAr: { contains: key } }, { searchEn: { contains: key } }];
    where.push(fullScope(access), {
      OR: [
        { ...ISSUED, number: { contains: q.trim().toUpperCase() } },
        ...(key === '' ? [] : [{ child: { OR: names } }]),
      ],
    });
  }
  return where;
}
