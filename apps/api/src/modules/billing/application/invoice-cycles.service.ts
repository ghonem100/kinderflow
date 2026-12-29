/** Where a cycle stands, and asking for its drafts (KF-S6-BILL-006). */
import { Injectable } from '@nestjs/common';

import type { InvoiceRun } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import { isTooEarly, type Cycle } from '../domain/cycle.ts';
import { CycleReader, type BilledChild } from './cycle-reader.ts';
import { enqueueRun } from './invoice-runs.ts';
import { WAITS_FOR_OWNER } from './invoice-store.ts';
import { NurseryClock } from './nursery-clock.ts';

export interface RunRequest {
  readonly cycle_month: string;
  readonly branch_id?: string;
  readonly refresh_drafts?: boolean;
}
interface Sum {
  readonly count: number;
  readonly totalMinor: number;
}
export interface CycleState {
  readonly cycle: Cycle;
  readonly branchId: string | null;
  readonly children: number;
  readonly toCreate: number;
  readonly drafts: Sum;
  readonly issued: Sum;
  readonly waitingForApproval: number;
  readonly missing: readonly BilledChild[];
  readonly latestRun: InvoiceRun | null;
}

@Injectable()
export class InvoiceCyclesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cycles: CycleReader,
    private readonly clock: NurseryClock,
    private readonly queues: QueueRegistry,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  state(tenantId: string, month: string, branchId: string | null): Promise<CycleState> {
    return this.prisma.unitOfWork(tenantId, async () => {
      await this.requireBranch(branchId);
      const cycle = await this.cycles.cycle(month);
      const children = await this.cycles.children(cycle, branchId);
      const assigned = await this.cycles.assigned(cycle, children);
      const db = this.prisma.client;
      const where = {
        cycle: month,
        kind: 'CYCLE',
        ...(branchId !== null && { branchId }),
      } as const;
      const billed = await db.invoice.findMany({
        where: { cycle: month, kind: 'CYCLE', childId: { in: children.map(({ id }) => id) } },
        select: { childId: true },
      });
      const hasInvoice = new Set(billed.map(({ childId }) => childId));
      const sum = async (status: 'DRAFT' | { not: 'DRAFT' }): Promise<Sum> => {
        const { _count: count, _sum: total } = await db.invoice.aggregate({
          where: { ...where, status },
          _count: true,
          _sum: { totalMinor: true },
        });
        return { count, totalMinor: total.totalMinor ?? 0 };
      };
      return {
        cycle,
        branchId,
        children: children.length,
        toCreate: children.filter(({ id }) => assigned.has(id) && !hasInvoice.has(id)).length,
        drafts: await sum('DRAFT'),
        issued: await sum({ not: 'DRAFT' }),
        waitingForApproval: await db.invoice.count({ where: { ...where, ...WAITS_FOR_OWNER } }),
        missing: children.filter(({ id }) => !assigned.has(id)),
        latestRun: await db.invoiceRun.findFirst({
          where: { cycle: month, branchId },
          orderBy: { id: 'desc' },
        }),
      };
    });
  }

  /** The same request again answers with the run that it made. */
  async request(
    tenantId: string,
    userId: string,
    input: RunRequest,
    requestKey: string,
  ): Promise<InvoiceRun> {
    const branchId = input.branch_id ?? null;
    const run = await this.prisma.unitOfWork(tenantId, async () => {
      const db = this.prisma.client.invoiceRun;
      const made = await db.findFirst({ where: { requestKey } });
      if (made) return made;
      await this.requireBranch(branchId);
      const cycle = await this.cycles.cycle(input.cycle_month);
      if (isTooEarly(cycle, await this.clock.today()))
        requireValid({ pointer: '/cycle_month', code: 'too_early', message: 'is too far ahead' });
      const row = await db.create({
        data: {
          tenantId,
          cycle: cycle.month,
          branchId,
          refreshDrafts: input.refresh_drafts ?? false,
          requestKey,
          requestedBy: userId,
        },
      });
      const after = { cycle: row.cycle, refresh_drafts: row.refreshDrafts };
      await this.audit.write({
        action: 'INVOICE-RUN-REQUESTED',
        entityType: 'invoices',
        entityId: row.id,
        branchId,
        after,
        recordValues: Object.keys(after),
      });
      return row;
    });
    if (run.finishedAt === null) await enqueueRun(this.queues, { tenantId, runId: run.id });
    return run;
  }

  run(tenantId: string, id: string): Promise<InvoiceRun> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const run = await this.prisma.client.invoiceRun.findFirst({ where: { id } });
      if (!run) throw await this.tripwire.notFound('invoice_runs', id);
      return run;
    });
  }

  private async requireBranch(id: string | null): Promise<void> {
    if (id !== null && (await this.prisma.client.branch.count({ where: { id } })) === 0)
      throw await this.tripwire.notFound('branches', id);
  }
}
