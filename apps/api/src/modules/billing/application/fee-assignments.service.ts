/**
 * Which plan a child has, and from when to when (KF-S6-BILL-005). The days of one child
 * never overlap; the database holds that too.
 */
import { Injectable } from '@nestjs/common';

import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid, requireVersion } from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { dayOf, isoDay } from '../../../shared-kernel/time/calendar.ts';
import { ChildAccess, isInCare, type ChildRow } from '../../children/index.ts';
import {
  AssignmentStore,
  WITH_PLAN,
  type AssignmentDays,
  type AssignmentRow,
} from './assignment-store.ts';
import { lockPlan } from './locks.ts';

export interface AssignmentInput {
  readonly fee_plan_id: string;
  readonly starts_on: string;
  readonly ends_on?: string | null;
}

export interface SeenAssignment extends AssignmentRow {
  /** Not to the reception. */
  readonly showsAmounts: boolean;
}

@Injectable()
export class FeeAssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly tripwire: CrossTenantTripwire,
    private readonly store: AssignmentStore,
  ) {}

  list(tenantId: string, access: Access, childId: string): Promise<SeenAssignment[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const child = await this.children.find(access, childId);
      const rows = await this.prisma.client.feeAssignment.findMany({
        where: { childId },
        include: WITH_PLAN,
        orderBy: { startsOn: 'desc' },
      });
      return rows.map((row) => seenBy(access, child, row));
    });
  }

  create(
    tenantId: string,
    access: Access,
    childId: string,
    input: AssignmentInput,
  ): Promise<SeenAssignment> {
    return this.prisma.unitOfWork(tenantId, () => this.createHere(access, childId, input));
  }

  /** Inside a unit of work. */
  async createHere(
    access: Access,
    childId: string,
    input: AssignmentInput,
  ): Promise<SeenAssignment> {
    const child = await this.children.hold(access, childId);
    await lockPlan(input.fee_plan_id);
    const plan = await this.prisma.client.feePlan.findFirst({ where: { id: input.fee_plan_id } });
    if (!plan) throw await this.tripwire.notFound('fee_plans', input.fee_plan_id);
    if (plan.archivedAt !== null)
      requireValid({ pointer: '/fee_plan_id', code: 'archived', message: 'is archived' });
    const days = daysOf(input.starts_on, input.ends_on ?? null);
    await this.requireFree(childId, days, null);
    const row = await this.prisma.client.feeAssignment.create({
      data: { tenantId: child.tenantId, childId, feePlanId: plan.id, ...days },
      include: WITH_PLAN,
    });
    await this.store.audited('FEE-ASSIGNMENT-CREATED', child, null, row);
    return seenBy(access, child, row);
  }

  /** Inside a unit of work: the children who have, or had, a plan. Or only whether this one has. */
  async assigned(childId?: string): Promise<ReadonlySet<string>> {
    const rows = await this.prisma.client.feeAssignment.findMany({
      where: childId === undefined ? {} : { childId },
      distinct: ['childId'],
      select: { childId: true },
    });
    return new Set(rows.map(({ childId }) => childId));
  }

  /** The latest one. Those before it are history. */
  update(
    tenantId: string,
    access: Access,
    childId: string,
    version: number,
    changes: Partial<Pick<AssignmentInput, 'starts_on' | 'ends_on'>>,
  ): Promise<SeenAssignment> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const child = await this.children.lock(access, childId);
      const db = this.prisma.client.feeAssignment;
      const before = await db.findFirst({
        where: { childId },
        include: WITH_PLAN,
        orderBy: { startsOn: 'desc' },
      });
      if (!before) throw new AppError('RESOURCE_NOT_FOUND');
      requireVersion(before, version);
      const days = daysOf(
        changes.starts_on ?? isoDay(before.startsOn),
        changes.ends_on === undefined ? before.endsOn && isoDay(before.endsOn) : changes.ends_on,
      );
      if (days.endsOn === null && !isInCare(child.status))
        throw new AppError('STATE_TRANSITION_INVALID');
      await this.requireFree(childId, days, before.id);
      const row = await this.store.write(before, days);
      await this.store.audited('FEE-ASSIGNMENT-UPDATED', child, before, row);
      return seenBy(access, child, row);
    });
  }

  private async requireFree(
    childId: string,
    { startsOn, endsOn }: AssignmentDays,
    except: string | null,
  ): Promise<void> {
    const taken = await this.prisma.client.feeAssignment.count({
      where: {
        childId,
        ...(except !== null && { id: { not: except } }),
        ...(endsOn !== null && { startsOn: { lte: endsOn } }),
        OR: [{ endsOn: null }, { endsOn: { gte: startsOn } }],
      },
    });
    if (taken > 0)
      throw new AppError('DUPLICATE_RESOURCE', {
        detail: 'The child has a fee plan on some of these days. End that one first.',
      });
  }
}

function daysOf(from: string, to: string | null): AssignmentDays {
  if (to !== null && to < from)
    requireValid({ pointer: '/ends_on', code: 'before_start', message: 'before starts_on' });
  return { startsOn: dayOf(from), endsOn: to === null ? null : dayOf(to) };
}

const seenBy = (access: Access, child: ChildRow, row: AssignmentRow): SeenAssignment => ({
  ...row,
  showsAmounts: seesAmounts(access, child.branchId) || child.guardians.length > 0,
});

/** FL-03: the reception knows the names of the plans, and not what they cost. */
export const seesAmounts = (access: Access, branchId: string): boolean =>
  access.tenant || access.rolesAt({ branchId }).has('BRANCH_MANAGER');

/** The same for what belongs to no branch. */
export const seesAnyAmounts = (access: Access): boolean =>
  access.tenant || access.branchIds.some((branchId) => seesAmounts(access, branchId));
