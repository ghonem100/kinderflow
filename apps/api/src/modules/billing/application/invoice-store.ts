/**
 * The one place that writes drafts (KF-S6-BILL-006, -007). Lines are replaced and never
 * changed, and the totals are always worked out from them.
 */
import { Injectable } from '@nestjs/common';
import type { InvoiceFlag } from '@kf/contracts';
import { isCurrency, Money, type Currency } from '@kf/shared';

import type { Invoice, InvoiceLine, Prisma } from '../../../generated/prisma/client.ts';
import { canonicalJson, type JsonValue } from '../../../shared-kernel/audit/canonical-json.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireWritten } from '../../../shared-kernel/database/versioned.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import { cycleBefore, type Cycle } from '../domain/cycle.ts';
import {
  flagsOf,
  hasManualDiscount,
  linesOf,
  totalsOf,
  type InvoiceInput,
  type Line,
  type Snapshot,
} from '../domain/invoice.ts';
import { CURRENCY } from '../domain/terms.ts';
import { raw } from './locks.ts';

export const WITH_LINES = {
  lines: { orderBy: { position: 'asc' } },
} as const satisfies Prisma.InvoiceInclude;
export type DraftRow = Prisma.InvoiceGetPayload<{ include: typeof WITH_LINES }>;

export const currencyOf = (row: { readonly currency: string }): Currency => {
  if (!isCurrency(row.currency)) throw new Error(`unknown currency ${row.currency}`);
  return row.currency;
};

const lineOf = (row: InvoiceLine, currency: Currency): Line => ({
  type: row.type,
  description: { ar: row.descriptionAr, en: row.descriptionEn },
  amount: Money.of(row.amountMinor, currency),
  reason: row.reason,
  componentId: row.componentId,
  snapshot: row.snapshot as unknown as Snapshot | null,
});
export const linesOfRow = (row: DraftRow): Line[] =>
  row.lines.map((line) => lineOf(line, currencyOf(row)));

/**
 * One at a time calculates invoices of a nursery. Not one for each cycle: a fee that is
 * billed ONCE looks at the others.
 */
export const lockCalculation = (tenantId: string): Promise<unknown> =>
  raw().$executeRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${`invoice-drafts:${tenantId}`}, 0))`;

const BY_HAND = { type: 'ADJUSTMENT', amountMinor: { lt: 0 } } as const;
/** BR-07: drafts that an owner has to look at. */
export const WAITS_FOR_OWNER = {
  status: 'DRAFT',
  discountApprovedAt: null,
  lines: { some: BY_HAND },
} as const satisfies Prisma.InvoiceWhereInput;

@Injectable()
export class InvoiceStore {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
  ) {}

  /** What the child was billed in the cycle before, to notice what is unusual. */
  async previous(childIds: readonly string[], month: string): Promise<ReadonlyMap<string, Money>> {
    const rows = await this.prisma.client.invoice.findMany({
      where: { childId: { in: [...childIds] }, kind: 'CYCLE', cycle: cycleBefore(month) },
      select: { childId: true, totalMinor: true, currency: true },
    });
    return new Map(rows.map((row) => [row.childId, Money.of(row.totalMinor, currencyOf(row))]));
  }

  async create(
    child: { readonly id: string; readonly branchId: string },
    cycle: Cycle,
    lines: readonly Line[],
    { previous = null, lateFeeForId = null }: CreateOptions = {},
  ): Promise<DraftRow> {
    const { id } = await this.prisma.client.invoice.create({
      data: {
        tenantId: tenantId(),
        kind: lateFeeForId === null ? 'CYCLE' : 'PENALTY',
        lateFeeForId,
        childId: child.id,
        branchId: child.branchId,
        cycle: cycle.month,
        periodFrom: cycle.from,
        periodTo: cycle.to,
        currency: CURRENCY,
        ...columnsOf(lines, CURRENCY, previous),
      },
      select: { id: true },
    });
    await this.writeLines(id, lines);
    const row = await this.read(id);
    await this.audited('INVOICE-DRAFTED', null, row);
    return row;
  }

  /**
   * The lines that a draft has from now on. An approval was for other numbers, so it falls
   * away unless nothing changed.
   */
  async replace(
    before: DraftRow,
    lines: readonly Line[],
    { previous, action, at }: ReplaceOptions,
  ): Promise<DraftRow> {
    if (sameLines(linesOfRow(before), lines) && isAt(before, at)) return before;
    await this.prisma.client.invoiceLine.deleteMany({ where: { invoiceId: before.id } });
    await this.writeLines(before.id, lines);
    await this.write(before, {
      ...columnsOf(lines, currencyOf(before), previous),
      ...at,
      discountApprovedAt: null,
      discountApprovedBy: null,
    });
    const row = await this.read(before.id);
    await this.audited(action, before, row);
    return row;
  }

  /**
   * Calculates a draft again. What people adjusted stays, unless it would now take off more
   * than there is. Null: the child has no plan left in the cycle, and the draft is gone.
   */
  async recalculate(
    before: DraftRow,
    child: { readonly branchId: string },
    input: InvoiceInput | undefined,
    previous: Money | null,
  ): Promise<DraftRow | null> {
    const lines = input ? linesOf(input) : null;
    if (lines === null) {
      await this.remove(before);
      return null;
    }
    const adjusted = linesOfRow(before).filter(({ type }) => type === 'ADJUSTMENT');
    const all = [...lines, ...adjusted];
    const fits = !totalsOf(all, currencyOf(before)).total.isNegative;
    return this.replace(before, fits ? all : lines, {
      previous,
      action: 'INVOICE-RECALCULATED',
      at: { branchId: child.branchId, periodFrom: input!.period.from, periodTo: input!.period.to },
    });
  }

  async remove(before: DraftRow): Promise<void> {
    await this.prisma.client.invoiceLine.deleteMany({ where: { invoiceId: before.id } });
    const { count } = await this.prisma.client.invoice.deleteMany({
      where: { id: before.id, version: before.version, status: 'DRAFT' },
    });
    requireWritten(count);
    await this.audited('INVOICE-DISCARDED', before, null);
  }

  /** Only a draft, as it was read. */
  async write(
    { id, version }: Pick<Invoice, 'id' | 'version'>,
    data: Prisma.InvoiceUncheckedUpdateManyInput,
  ): Promise<void> {
    const { count } = await this.prisma.client.invoice.updateMany({
      where: { id, version, status: 'DRAFT' },
      data: { ...data, version: { increment: 1 } },
    });
    requireWritten(count);
  }

  read(id: string): Promise<DraftRow> {
    return this.prisma.client.invoice.findFirstOrThrow({ where: { id }, include: WITH_LINES });
  }

  audited(action: string, before: DraftRow | null, after: DraftRow | null): Promise<void> {
    const row = (after ?? before)!;
    return this.audit.write({
      action,
      entityType: 'invoices',
      entityId: row.id,
      branchId: row.branchId,
      ...(before && { before: trace(before) }),
      ...(after && { after: trace(after) }),
      recordValues: Object.keys(trace(row)),
    });
  }

  private async writeLines(invoiceId: string, lines: readonly Line[]): Promise<void> {
    await this.prisma.client.invoiceLine.createMany({
      data: lines.map((line, index) => ({
        tenantId: tenantId(),
        invoiceId,
        position: index + 1,
        type: line.type,
        descriptionAr: line.description.ar,
        descriptionEn: line.description.en,
        amountMinor: line.amount.minor,
        reason: line.reason,
        componentId: line.componentId,
        ...(line.snapshot && { snapshot: { ...line.snapshot } }),
      })),
    });
  }
}

interface CreateOptions {
  readonly previous?: Money | null;
  /** The overdue invoice, for a late fee. */
  readonly lateFeeForId?: string | null;
}

type Place = Pick<Invoice, 'branchId' | 'periodFrom' | 'periodTo'>;
interface ReplaceOptions {
  readonly previous: Money | null;
  readonly action: string;
  /** Where and when it is for, if that may have changed. */
  readonly at?: Place;
}
const isAt = (row: DraftRow, at: Place | undefined): boolean =>
  at === undefined ||
  (row.branchId === at.branchId &&
    row.periodFrom.getTime() === at.periodFrom.getTime() &&
    row.periodTo.getTime() === at.periodTo.getTime());

const tenantId = (): string => getTenantStore()!.tenantId!;

function columnsOf(lines: readonly Line[], currency: Currency, previous: Money | null) {
  const { subtotal, discount, adjustment, total } = totalsOf(lines, currency);
  return {
    subtotalMinor: subtotal.minor,
    discountMinor: discount.minor,
    adjustmentMinor: adjustment.minor,
    totalMinor: total.minor,
    flags: flagsOf(lines, total, previous) as InvoiceFlag[],
  };
}

const comparable = (lines: readonly Line[]): string =>
  canonicalJson(JSON.parse(JSON.stringify(lines)) as JsonValue);
const sameLines = (a: readonly Line[], b: readonly Line[]): boolean =>
  comparable(a) === comparable(b);

export const needsApproval = (row: DraftRow): boolean =>
  row.discountApprovedAt === null && hasManualDiscount(linesOfRow(row));

const trace = (row: DraftRow) => ({
  status: row.status,
  kind: row.kind,
  number: row.number,
  child_id: row.childId,
  cycle: row.cycle,
  subtotal_minor: row.subtotalMinor,
  discount_minor: row.discountMinor,
  adjustment_minor: row.adjustmentMinor,
  total_minor: row.totalMinor,
  adjustments: row.lines
    .filter(({ type }) => type === 'ADJUSTMENT')
    .map(({ descriptionEn, amountMinor, reason }) => ({
      description_en: descriptionEn,
      amount_minor: amountMinor,
      reason,
    })),
  discount_approved: row.discountApprovedAt !== null,
  version: row.version,
});
