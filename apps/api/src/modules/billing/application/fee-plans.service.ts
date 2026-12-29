/** Fee plans and what they are made of (KF-S6-BILL-003). */
import { Injectable } from '@nestjs/common';
import type { FeeComponentType, FeePeriod } from '@kf/contracts';

import type { Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import {
  requireValid,
  requireVersion,
  requireWritten,
} from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import { CURRENCY } from '../domain/terms.ts';
import { lockPlan } from './locks.ts';
import { NurseryClock } from './nursery-clock.ts';

interface Name {
  readonly ar: string;
  readonly en: string;
}
export interface ComponentInput {
  readonly id?: string;
  readonly name: Name;
  readonly type: FeeComponentType;
  readonly amount_minor: number;
  readonly period: FeePeriod;
  readonly discountable?: boolean;
}
export interface PlanInput {
  readonly name: Name;
  readonly components: readonly ComponentInput[];
}

export const WITH_COMPONENTS = {
  components: { orderBy: { position: 'asc' } },
} as const satisfies Prisma.FeePlanInclude;
export type PlanRow = Prisma.FeePlanGetPayload<{ include: typeof WITH_COMPONENTS }>;
export type SeenPlan = PlanRow & { readonly activeAssignments: number };

@Injectable()
export class FeePlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: NurseryClock,
    private readonly tripwire: CrossTenantTripwire,
    private readonly outbox: Outbox,
    private readonly audit: AuditWriter,
  ) {}

  list(tenantId: string, archived: boolean, { after, take }: Keyset): Promise<SeenPlan[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const rows = await this.prisma.client.feePlan.findMany({
        where: {
          archivedAt: archived ? { not: null } : null,
          ...(after !== null && { id: { gt: after } }),
        },
        include: WITH_COMPONENTS,
        orderBy: { id: 'asc' },
        take,
      });
      return this.counted(rows);
    });
  }

  get(tenantId: string, id: string): Promise<SeenPlan> {
    return this.prisma.unitOfWork(tenantId, () => this.find(id));
  }

  create(tenantId: string, input: PlanInput): Promise<SeenPlan> {
    return this.prisma.unitOfWork(tenantId, () => this.createHere(input));
  }

  /** Inside a unit of work. */
  async createHere(input: PlanInput): Promise<SeenPlan> {
    if (input.components.some(({ id }) => id !== undefined)) requireValid(unknownComponent);
    const { id } = await this.prisma.client.feePlan.create({
      data: {
        tenantId: getTenantStore()!.tenantId!,
        nameAr: input.name.ar,
        nameEn: input.name.en,
        currency: CURRENCY,
      },
    });
    await this.writeComponents(id, [], input.components);
    const plan = await this.find(id);
    await this.outbox.publish('FeePlanChanged', { fee_plan_id: plan.id, change: 'created' });
    await this.audited('FEE-PLAN-CREATED', null, plan);
    return plan;
  }

  /** Inside a unit of work: those that a child can still be given. */
  open(): Promise<{ id: string; nameAr: string; nameEn: string }[]> {
    return this.prisma.client.feePlan.findMany({
      where: { archivedAt: null },
      select: { id: true, nameAr: true, nameEn: true },
      orderBy: { id: 'asc' },
    });
  }

  update(
    tenantId: string,
    id: string,
    version: number,
    { name, components }: Partial<PlanInput>,
  ): Promise<SeenPlan> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.current(id, version);
      if (!name && !components) return before;
      if (components) await this.writeComponents(id, before.components, components);
      await this.write(before, name ? { nameAr: name.ar, nameEn: name.en } : {});
      const plan = await this.find(id);
      await this.outbox.publish('FeePlanChanged', { fee_plan_id: plan.id, change: 'changed' });
      await this.audited('FEE-PLAN-UPDATED', before, plan);
      return plan;
    });
  }

  archive(tenantId: string, id: string, version: number): Promise<SeenPlan> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.current(id, version);
      if (before.activeAssignments > 0)
        requireValid({
          pointer: '',
          code: 'active_assignments',
          message: `${before.activeAssignments} children have this plan`,
        });
      await this.write(before, { archivedAt: new Date() });
      const plan = await this.find(id);
      await this.outbox.publish('FeePlanChanged', { fee_plan_id: plan.id, change: 'archived' });
      await this.audited('FEE-PLAN-ARCHIVED', before, plan);
      return plan;
    });
  }

  private async find(id: string): Promise<SeenPlan> {
    const row = await this.prisma.client.feePlan.findFirst({
      where: { id },
      include: WITH_COMPONENTS,
    });
    if (!row) throw await this.tripwire.notFound('fee_plans', id);
    return (await this.counted([row]))[0]!;
  }

  /** Locked, as the client read it, and not archived. */
  private async current(id: string, version: number): Promise<SeenPlan> {
    await lockPlan(id);
    const plan = await this.find(id);
    requireVersion(plan, version);
    if (plan.archivedAt !== null) throw new AppError('STATE_TRANSITION_INVALID');
    return plan;
  }

  private async counted(rows: readonly PlanRow[]): Promise<SeenPlan[]> {
    const today = await this.clock.today();
    const counts = await this.prisma.client.feeAssignment.groupBy({
      by: ['feePlanId'],
      where: {
        feePlanId: { in: rows.map(({ id }) => id) },
        OR: [{ endsOn: null }, { endsOn: { gte: today } }],
      },
      _count: { childId: true },
    });
    const of = new Map(counts.map((it) => [it.feePlanId, it._count.childId]));
    return rows.map((row) => ({ ...row, activeAssignments: of.get(row.id) ?? 0 }));
  }

  private async write(
    { id, version }: PlanRow,
    data: Prisma.FeePlanUncheckedUpdateManyInput,
  ): Promise<void> {
    const { count } = await this.prisma.client.feePlan.updateMany({
      where: { id, version },
      data: { ...data, version: { increment: 1 } },
    });
    requireWritten(count);
  }

  /** A component that stays keeps its id: a ONCE fee is known by it. */
  private async writeComponents(
    feePlanId: string,
    before: PlanRow['components'],
    components: readonly ComponentInput[],
  ): Promise<void> {
    const kept = components.flatMap(({ id }) => (id === undefined ? [] : [id]));
    const known = new Set(before.map(({ id }) => id));
    if (kept.some((id) => !known.has(id)) || new Set(kept).size !== kept.length)
      requireValid(unknownComponent);
    const db = this.prisma.client.feeComponent;
    await db.deleteMany({ where: { feePlanId, id: { notIn: kept } } });
    for (const [index, { id, name, ...it }] of components.entries()) {
      const data = {
        position: index + 1,
        nameAr: name.ar,
        nameEn: name.en,
        type: it.type,
        amountMinor: it.amount_minor,
        period: it.period,
        discountable: it.discountable ?? true,
      };
      if (id === undefined)
        await db.create({ data: { tenantId: getTenantStore()!.tenantId!, feePlanId, ...data } });
      else await db.updateMany({ where: { id }, data });
    }
  }

  private audited(action: string, before: SeenPlan | null, after: SeenPlan): Promise<void> {
    const is = trace(after);
    return this.audit.write({
      action,
      entityType: 'fee_plans',
      entityId: after.id,
      ...(before && { before: trace(before) }),
      after: is,
      recordValues: Object.keys(is),
    });
  }
}

const unknownComponent = {
  pointer: '/components',
  code: 'unknown',
  message: 'an id must be one of this plan, and once',
};

const trace = (plan: PlanRow) => ({
  name_ar: plan.nameAr,
  name_en: plan.nameEn,
  components: plan.components.map((it) => ({
    id: it.id,
    name_en: it.nameEn,
    type: it.type,
    amount_minor: it.amountMinor,
    period: it.period,
    discountable: it.discountable,
  })),
  archived: plan.archivedAt !== null,
  version: plan.version,
});
