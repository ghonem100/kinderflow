/** Writes fee assignments, for the use cases of the API and for the worker (KF-S6-BILL-005). */
import { Injectable } from '@nestjs/common';

import type { Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireWritten } from '../../../shared-kernel/database/versioned.ts';
import { isoDay } from '../../../shared-kernel/time/calendar.ts';
import { WITH_COMPONENTS } from './fee-plans.service.ts';

export const WITH_PLAN = {
  plan: { include: WITH_COMPONENTS },
} as const satisfies Prisma.FeeAssignmentInclude;
export type AssignmentRow = Prisma.FeeAssignmentGetPayload<{ include: typeof WITH_PLAN }>;

export interface AssignmentDays {
  readonly startsOn: Date;
  /** The last day. */
  readonly endsOn: Date | null;
}
interface Placed {
  readonly id: string;
  readonly branchId: string;
}

@Injectable()
export class AssignmentStore {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
  ) {}

  /**
   * AC1: a child who left has no plan after that day. Inside a unit of work, and it can run
   * again. True when something changed.
   */
  async endWith(childId: string, branchId: string, lastDay: Date): Promise<boolean> {
    const db = this.prisma.client.feeAssignment;
    const open = await db.findMany({
      where: { childId, OR: [{ endsOn: null }, { endsOn: { gt: lastDay } }] },
      include: WITH_PLAN,
    });
    for (const before of open) {
      if (before.startsOn > lastDay) {
        await db.deleteMany({ where: { id: before.id } });
        await this.audited('FEE-ASSIGNMENT-REMOVED', { id: childId, branchId }, before, null);
      } else {
        const row = await this.write(before, { startsOn: before.startsOn, endsOn: lastDay });
        await this.audited('FEE-ASSIGNMENT-UPDATED', { id: childId, branchId }, before, row);
      }
    }
    return open.length > 0;
  }

  async write(before: AssignmentRow, days: AssignmentDays): Promise<AssignmentRow> {
    const db = this.prisma.client.feeAssignment;
    const { count } = await db.updateMany({
      where: { id: before.id, version: before.version },
      data: { ...days, version: { increment: 1 } },
    });
    requireWritten(count);
    return db.findFirstOrThrow({ where: { id: before.id }, include: WITH_PLAN });
  }

  audited(
    action: string,
    child: Placed,
    before: AssignmentRow | null,
    after: AssignmentRow | null,
  ): Promise<void> {
    return this.audit.write({
      action,
      entityType: 'fee_assignments',
      entityId: (after ?? before)!.id,
      branchId: child.branchId,
      ...(before && { before: trace(before) }),
      ...(after && { after: trace(after) }),
      recordValues: ['child_id', 'fee_plan_id', 'starts_on', 'ends_on', 'version'],
    });
  }
}

const trace = (row: AssignmentRow) => ({
  child_id: row.childId,
  fee_plan_id: row.feePlanId,
  starts_on: isoDay(row.startsOn),
  ends_on: row.endsOn && isoDay(row.endsOn),
  version: row.version,
});
