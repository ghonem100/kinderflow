/**
 * What a cycle has to bill: the children who were in care, their plans, and the invoices that
 * are there already (KF-S6-BILL-006). The preview and the run both ask here, so they agree.
 */
import { Injectable } from '@nestjs/common';
import type { Currency } from '@kf/shared';
import { Money } from '@kf/shared';

import type { Prisma } from '../../../generated/prisma/client.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { cycleBefore, cycleOf, overlap, type Cycle } from '../domain/cycle.ts';
import type { InvoiceInput, NamedRule } from '../domain/invoice.ts';
import { siblingRanks } from '../domain/siblings.ts';
import { CURRENCY } from '../domain/terms.ts';
import { DiscountRulesService, engineRule } from './discount-rules.service.ts';
import { WITH_COMPONENTS } from './fee-plans.service.ts';
import { NurseryClock } from './nursery-clock.ts';

const YEARLY_CYCLES = 11;

export const BILLED_CHILD = {
  id: true,
  nameAr: true,
  nameEn: true,
  branchId: true,
  enrolledOn: true,
  withdrawnOn: true,
} as const satisfies Prisma.ChildSelect;
export type BilledChild = Prisma.ChildGetPayload<{ select: typeof BILLED_CHILD }>;

/** What a calculation needs of the nursery and the cycle, whichever child it is for. */
export interface CycleTerms {
  readonly cycle: Cycle;
  readonly rules: readonly NamedRule[];
  readonly ranks: ReadonlyMap<string, number>;
}

@Injectable()
export class CycleReader {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: NurseryClock,
    private readonly rules: DiscountRulesService,
  ) {}

  async cycle(month: string): Promise<Cycle> {
    return cycleOf(month, (await this.clock.settings()).billingCycleDay);
  }

  /** Who was in care on a day of the cycle. A child who was only admitted has not started. */
  inCare({ from, to }: Cycle, branchId: string | null = null): Prisma.ChildWhereInput {
    return {
      deletedAt: null,
      enrolledOn: { lte: to },
      OR: [{ withdrawnOn: null }, { withdrawnOn: { gte: from } }],
      ...(branchId !== null && { branchId }),
    };
  }

  children(cycle: Cycle, branchId: string | null): Promise<BilledChild[]> {
    return this.prisma.client.child.findMany({
      where: this.inCare(cycle, branchId),
      select: BILLED_CHILD,
      orderBy: { id: 'asc' },
    });
  }

  /** Children with a plan on a day of the cycle on which they were in care. */
  async assigned(cycle: Cycle, children: readonly BilledChild[]): Promise<ReadonlySet<string>> {
    const rows = await this.prisma.client.feeAssignment.findMany({
      where: { childId: { in: children.map(({ id }) => id) }, ...during(cycle) },
      select: { childId: true, startsOn: true, endsOn: true },
    });
    const careOf = new Map(children.map((child) => [child.id, careOfChild(child)]));
    return new Set(
      rows.flatMap(({ childId, startsOn: from, endsOn: to }) => {
        const present = overlap(cycle, careOf.get(childId)!);
        return present && overlap(present, { from, to }) ? [childId] : [];
      }),
    );
  }

  async terms(cycle: Cycle): Promise<CycleTerms> {
    const family = await this.prisma.client.child.findMany({
      where: this.inCare(cycle),
      select: {
        id: true,
        enrolledOn: true,
        dateOfBirth: true,
        guardians: { where: { isPrimary: true }, select: { guardianId: true } },
      },
    });
    const ranks = siblingRanks(
      family.map(({ guardians, enrolledOn, ...child }) => ({
        ...child,
        enrolledOn: enrolledOn!,
        primaryGuardians: guardians.map(({ guardianId }) => guardianId),
      })),
    );
    const rules = (await this.rules.current()).map((row) => ({
      ...engineRule(row, CURRENCY),
      name: { ar: row.nameAr, en: row.nameEn },
    }));
    return { cycle, rules, ranks };
  }

  /** For each child, what its invoice is calculated from. */
  async inputs(
    { cycle, rules, ranks }: CycleTerms,
    children: readonly BilledChild[],
  ): Promise<ReadonlyMap<string, InvoiceInput>> {
    const childId = { in: children.map(({ id }) => id) };
    const db = this.prisma.client;
    const assignments = await db.feeAssignment.findMany({
      where: { childId, ...during(cycle) },
      include: { plan: { include: WITH_COMPONENTS } },
      orderBy: { startsOn: 'asc' },
    });
    const components = assignments.flatMap(({ plan }) => plan.components);
    const rare = components.filter(({ period }) => period !== 'MONTHLY');
    const billed = await db.invoiceLine.findMany({
      where: {
        componentId: { in: rare.map(({ id }) => id) },
        invoice: { childId, kind: 'CYCLE', cycle: { not: cycle.month } },
      },
      select: { componentId: true, invoice: { select: { childId: true, cycle: true } } },
    });
    const yearAgo = cycleBefore(cycle.month, YEARLY_CYCLES);
    const isOnce = new Set(rare.filter(({ period }) => period === 'ONCE').map(({ id }) => id));
    const currency: Currency = CURRENCY;
    return new Map(
      children.map((child) => {
        const before = billed.filter(
          ({ componentId, invoice }) =>
            invoice.childId === child.id &&
            (isOnce.has(componentId!) || invoice.cycle >= yearAgo) &&
            // A later cycle that was made first does not take a yearly fee away from this one.
            (isOnce.has(componentId!) || invoice.cycle < cycle.month),
        );
        return [
          child.id,
          {
            period: cycle,
            currency,
            care: careOfChild(child),
            assigned: assignments
              .filter((it) => it.childId === child.id)
              .map(({ feePlanId, startsOn, endsOn, plan }) => ({
                feePlanId,
                from: startsOn,
                to: endsOn,
                components: plan.components.map((it) => ({
                  id: it.id,
                  name: { ar: it.nameAr, en: it.nameEn },
                  type: it.type,
                  amount: Money.of(it.amountMinor, currency),
                  period: it.period,
                  discountable: it.discountable,
                })),
              })),
            rules,
            siblingRank: ranks.get(child.id) ?? 1,
            billedBefore: new Set(before.map(({ componentId }) => componentId!)),
          },
        ];
      }),
    );
  }
}

const during = ({ from, to }: Cycle) => ({
  startsOn: { lte: to },
  OR: [{ endsOn: null }, { endsOn: { gte: from } }],
});

const careOfChild = ({ enrolledOn, withdrawnOn }: BilledChild) => ({
  from: enrolledOn!,
  to: withdrawnOn,
});
