/** Open balances by age (KF-S6-PAY-006). */
import { Injectable } from '@nestjs/common';
import { OVERDUE_BUCKET, type OverdueBucket } from '@kf/contracts';
import { Money } from '@kf/shared';

import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import { bucketOf } from '../domain/aging.ts';
import { CURRENCY } from '../domain/terms.ts';
import { OPEN } from './invoice-sight.ts';
import { NurseryClock } from './nursery-clock.ts';

export interface Aging {
  readonly asOf: Date;
  readonly branchId: string | null;
  readonly buckets: readonly {
    readonly bucket: OverdueBucket;
    readonly invoices: number;
    readonly balance: Money;
  }[];
  readonly total: Money;
  readonly overdue: Money;
}

@Injectable()
export class AgingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tripwire: CrossTenantTripwire,
    private readonly clock: NurseryClock,
  ) {}

  of(tenantId: string, access: Access, branchId: string | null): Promise<Aging> {
    return this.prisma.unitOfWork(tenantId, async () => {
      if (branchId === null && !access.tenant)
        requireValid({
          pointer: '/filter[branch_id]',
          code: 'required',
          message: 'name one of your branches',
        });
      if (branchId !== null) await this.requireBranch(access, branchId);
      const asOf = await this.clock.today();
      // One row for each due date, however many invoices there are.
      const dates = await this.prisma.client.invoice.groupBy({
        by: ['dueDate'],
        where: { ...OPEN, ...(branchId !== null && { branchId }) },
        _count: true,
        _sum: { balanceMinor: true },
      });
      const rows = dates.map(({ dueDate, _count: invoices, _sum: { balanceMinor: balance } }) => ({
        bucket: bucketOf(dueDate!, asOf),
        invoices,
        balance: Money.of(balance ?? 0, CURRENCY),
      }));
      const sum = (some: typeof rows) =>
        Money.sum(
          some.map(({ balance }) => balance),
          CURRENCY,
        );
      return {
        asOf,
        branchId,
        buckets: OVERDUE_BUCKET.map((bucket) => {
          const some = rows.filter((row) => row.bucket === bucket);
          const invoices = some.reduce((count, row) => count + row.invoices, 0);
          return { bucket, invoices, balance: sum(some) };
        }),
        total: sum(rows),
        overdue: sum(rows.filter(({ bucket }) => bucket !== 'not_due')),
      };
    });
  }

  private async requireBranch(access: Access, id: string): Promise<void> {
    if ((await this.prisma.client.branch.count({ where: { id } })) === 0)
      throw await this.tripwire.notFound('branches', id);
    if (!access.coversBranch(id)) throw await this.tripwire.outOfScope('branches', id);
  }
}
