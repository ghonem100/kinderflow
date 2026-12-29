/**
 * Makes the drafts of a cycle (KF-S6-BILL-006). A request is written down as a run, and the
 * worker goes through the children, some at a time. However often it runs, a child has one
 * invoice for a cycle.
 */
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';

import type { InvoiceRun } from '../../../generated/prisma/client.ts';
import { runWithAuditContext } from '../../../shared-kernel/audit/audit-context.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { isFinalAttempt } from '../../../shared-kernel/queue/queue-policy.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import type { TenantJobData } from '../../../shared-kernel/tenancy/worker-tenancy.ts';
import { linesOf } from '../domain/invoice.ts';
import { CycleReader, type BilledChild } from './cycle-reader.ts';
import { InvoiceStore, lockCalculation, WITH_LINES } from './invoice-store.ts';

export const INVOICING_QUEUE = 'invoicing';
const RUN = 'run';
const FIND = 'find-waiting';
const CHILDREN_AT_ONCE = 25;
const EVERY_MS = 5 * 60_000;
/** A run writes at least every few seconds, so one that is silent for this long lost its job. */
const SILENT_MS = 10 * 60_000;

export interface RunJob extends TenantJobData {
  readonly runId: string;
}
type Counted = 'created' | 'refreshed' | 'kept' | 'missingAssignment' | 'failed';
type Counts = Partial<Record<Counted, number>>;

/** After the commit. The same run is in the queue once. */
export async function enqueueRun(queues: QueueRegistry, data: RunJob): Promise<void> {
  await queues
    .queue<RunJob>(INVOICING_QUEUE)
    .add(RUN, data, { jobId: data.runId, removeOnComplete: true, removeOnFail: true });
}

@Injectable()
export class InvoiceRuns implements OnApplicationBootstrap {
  constructor(
    private readonly queues: QueueRegistry,
    private readonly prisma: PrismaService,
    private readonly cycles: CycleReader,
    private readonly store: InvoiceStore,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(InvoiceRuns.name);
  }

  async onApplicationBootstrap(): Promise<void> {
    this.queues.registerWorker(INVOICING_QUEUE, async (job: Job<RunJob>) => {
      if (job.name === FIND) return this.tick();
      const context = { actorId: null, traceId: `invoice-run-${job.data.runId}`, ip: null };
      await runWithAuditContext(context, async () => {
        try {
          await this.make(job.data);
        } catch (error) {
          if (isFinalAttempt(job, error)) await this.giveUp(job.data);
          throw error;
        }
      });
    });
    await this.queues
      .queue(INVOICING_QUEUE)
      .upsertJobScheduler(
        FIND,
        { every: EVERY_MS },
        { name: FIND, data: {}, opts: { removeOnComplete: true } },
      );
  }

  private async tick(): Promise<void> {
    await this.queueWaiting().catch((err: unknown) =>
      this.logger.error({ err }, 'waiting invoice runs could not be found; trying again'),
    );
  }

  /** Runs whose job was lost, between the commit and the queue or with the queue itself. */
  async queueWaiting(now = new Date()): Promise<void> {
    const before = new Date(now.getTime() - SILENT_MS);
    const waiting = await this.prisma.base.$queryRaw<{ tenant_id: string; run_id: string }[]>`
      SELECT tenant_id, run_id FROM waiting_invoice_runs(${before})`;
    for (const { tenant_id: tenantId, run_id: runId } of waiting)
      await enqueueRun(this.queues, { tenantId, runId });
  }

  /** It can run again after a crash: it goes on with the children after those it has done. */
  async make({ tenantId, runId }: RunJob): Promise<void> {
    const inTenant = <T>(fn: () => Promise<T>) => this.prisma.unitOfWork(tenantId, fn);
    const db = this.prisma.client.invoiceRun;
    const started = await inTenant(async () => {
      const run = await db.findFirst({ where: { id: runId } });
      if (!run || run.finishedAt !== null) return null;
      const children = await this.cycles.children(await this.cycles.cycle(run.cycle), run.branchId);
      await db.updateMany({
        where: { id: runId },
        data: { status: 'RUNNING', total: children.length },
      });
      return { run, children };
    });
    if (started === null) return;
    const { run, children } = started;
    for (let at = run.done; at < children.length; at += CHILDREN_AT_ONCE) {
      const some = children.slice(at, at + CHILDREN_AT_ONCE);
      await inTenant(() => this.some(run, some)).catch(async (err: unknown) => {
        // One child must not stop the others.
        this.logger.warn({ err, runId }, 'a group of invoices failed; trying one by one');
        for (const child of some)
          await inTenant(() => this.some(run, [child])).catch(async (error: unknown) => {
            this.logger.error({ err: error, runId, childId: child.id }, 'no invoice was made');
            await inTenant(() => this.count(runId, 1, { failed: 1 }));
          });
      });
    }
    await inTenant(() =>
      db.updateMany({
        where: { id: runId, finishedAt: null },
        data: { status: 'COMPLETED', finishedAt: new Date() },
      }),
    );
  }

  private async some(run: InvoiceRun, children: readonly BilledChild[]): Promise<void> {
    await lockCalculation(run.tenantId);
    const cycle = await this.cycles.cycle(run.cycle);
    const inputs = await this.cycles.inputs(await this.cycles.terms(cycle), children);
    const ids = children.map(({ id }) => id);
    const previous = await this.store.previous(ids, run.cycle);
    const existing = await this.prisma.client.invoice.findMany({
      where: { childId: { in: ids }, cycle: run.cycle, kind: 'CYCLE' },
      include: WITH_LINES,
    });
    const counts: Counts = {};
    const add = (what: Counted) => (counts[what] = (counts[what] ?? 0) + 1);
    for (const child of children) {
      const input = inputs.get(child.id);
      const last = previous.get(child.id) ?? null;
      const there = existing.find(({ childId }) => childId === child.id);
      const lines = input ? linesOf(input) : null;
      if (there?.status === 'DRAFT' && run.refreshDrafts) {
        await this.store.recalculate(there, child, input, last);
        add(lines === null ? 'missingAssignment' : 'refreshed');
      } else if (there) add('kept');
      else if (lines === null) add('missingAssignment');
      else {
        await this.store.create(child, cycle, lines, { previous: last });
        add('created');
      }
    }
    await this.count(run.id, children.length, counts);
  }

  private async count(id: string, done: number, counts: Counts): Promise<void> {
    const more = Object.entries(counts).map(([what, by]) => [what, { increment: by }]);
    await this.prisma.client.invoiceRun.updateMany({
      where: { id },
      data: { done: { increment: done }, ...Object.fromEntries(more) },
    });
  }

  private async giveUp({ tenantId, runId }: RunJob): Promise<void> {
    this.logger.error({ tenantId, runId }, 'an invoice run failed');
    await this.prisma.unitOfWork(tenantId, () =>
      this.prisma.client.invoiceRun.updateMany({
        where: { id: runId, finishedAt: null },
        data: { status: 'FAILED', finishedAt: new Date() },
      }),
    );
  }
}
