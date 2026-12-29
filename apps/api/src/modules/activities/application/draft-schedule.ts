/**
 * Writes the drafts before the teachers go home (KF-S4-RPT-006; Blueprint §5). Worker
 * process. One job for a classroom and day, in a queue of its own, because a model can
 * be behind it (KF-S5-AI-004), and a slow one must hold up nothing else.
 */
import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';

import type { DailyReport } from '../../../generated/prisma/client.ts';
import { runWithAuditContext } from '../../../shared-kernel/audit/audit-context.ts';
import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { NonRetryableJobError } from '../../../shared-kernel/queue/queue-policy.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import type { TenantJobData } from '../../../shared-kernel/tenancy/worker-tenancy.ts';
import { DAY_MS, dayOf, isoDay } from '../../../shared-kernel/time/calendar.ts';
import { isDraftDue } from '../domain/draft-time.ts';
import { DayReader } from './day-reader.ts';
import { ReportDrafter } from './drafter.ts';

export const REPORTS_QUEUE = 'daily-reports';
const FIND = 'find-due';
/** Branches close at different times, and activities still arrive after that. */
const EVERY_MS = 15 * 60_000;
const CLASSROOMS_AT_ONCE = 4;
const CHILDREN_AT_ONCE = 4;

export interface DraftJob extends TenantJobData {
  readonly classroomId: string;
  readonly date: string;
}
type Raw = Pick<PrismaService['base'], '$queryRaw'>;
const raw = (): Raw => getTenantStore()!.tx as unknown as Raw;

@Injectable()
export class DraftSchedule implements OnApplicationBootstrap {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly queues: QueueRegistry,
    private readonly prisma: PrismaService,
    private readonly days: DayReader,
    private readonly drafter: ReportDrafter,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(DraftSchedule.name);
  }

  async onApplicationBootstrap(): Promise<void> {
    this.queues.registerWorker(
      REPORTS_QUEUE,
      async (job: Job<DraftJob>) => {
        if (job.name === FIND) await this.tick();
        else await this.draft(job.data);
      },
      // The rest waits in the queue, however many classrooms close at three.
      { concurrency: CLASSROOMS_AT_ONCE },
    );
    await this.queues
      .queue(REPORTS_QUEUE)
      .upsertJobScheduler(
        FIND,
        { every: EVERY_MS },
        { name: FIND, data: {}, opts: { removeOnComplete: true } },
      );
  }

  /** The next tick is the retry. A classroom has retries of its own, and the DLQ. */
  private async tick(): Promise<void> {
    await this.queueDue().catch((err: unknown) =>
      this.logger.error({ err }, 'due reports could not be found; trying again'),
    );
  }

  async queueDue(now = new Date()): Promise<void> {
    for (const { tenantId, classroomId, date } of await this.due(now))
      await this.queues
        .queue<DraftJob>(REPORTS_QUEUE)
        // The same name while it waits or runs, so that it is there once.
        .add(
          'draft',
          { tenantId, classroomId, date },
          {
            jobId: `draft-${classroomId}-${date}`,
            removeOnComplete: true,
            // The DLQ has it. A child who comes later needs the name free again.
            removeOnFail: true,
          },
        );
  }

  /** Classrooms with a report that nobody drafted, although there is something to tell. */
  async due(now = new Date()): Promise<DraftJob[]> {
    const { draftLeadMinutes } = this.config.reports;
    const tenants = await this.prisma.base.$queryRaw<{ id: string }[]>`
      SELECT report_draft_tenants(${isoDay(now)}::date) AS id`;
    const jobs: DraftJob[] = [];
    const today = dayOf(isoDay(now));
    const around = [-DAY_MS, 0, DAY_MS].map((by) => new Date(today.getTime() + by));
    for (const { id: tenantId } of tenants) {
      const found = await this.prisma.unitOfWork(tenantId, async () => {
        const empty = await this.prisma.client.dailyReport.findMany({
          where: { status: 'EMPTY', date: { in: around } },
          select: {
            childId: true,
            classroomId: true,
            date: true,
            branch: { select: { timezone: true, closingTime: true } },
          },
          orderBy: [{ date: 'asc' }, { classroomId: 'asc' }],
        });
        const due = empty.filter(({ date, branch }) =>
          isDraftDue(date, branch, draftLeadMinutes, now),
        );
        const entriesOf = await this.days.entries(due);
        return due.filter((report) => entriesOf(report).length > 0);
      });
      const byClassroom = new Map(
        found.map(({ classroomId, date }) => {
          const day = isoDay(date);
          return [`${classroomId} ${day}`, { tenantId, classroomId, date: day }] as const;
        }),
      );
      jobs.push(...byClassroom.values());
    }
    return jobs;
  }

  /**
   * Only what nobody touched: a report that a teacher sent back waits for the teacher.
   * One child that fails holds up no other, and a retry finds the rest done.
   *
   * Where the model failed, the template wrote the draft, so there is nothing to retry. The
   * job goes to the DLQ all the same, and that is an alert.
   */
  async draft({ tenantId, classroomId, date }: DraftJob): Promise<void> {
    const reports = await this.prisma.unitOfWork(tenantId, () =>
      this.prisma.client.dailyReport.findMany({
        where: { classroomId, date: dayOf(date), status: 'EMPTY' },
        select: { id: true, childId: true },
        orderBy: { id: 'asc' },
      }),
    );
    const errors: unknown[] = [];
    let fallbacks = 0;
    const inOneGo = async ({ id, childId }: { id: string; childId: string }) => {
      const ofReport = <T>(use: (report: DailyReport) => Promise<T>): Promise<T | null> =>
        this.prisma.unitOfWork(tenantId, async () => {
          // As whoever logs or approves does.
          await raw().$queryRaw`
            SELECT id FROM children WHERE id = ${childId}::uuid FOR NO KEY UPDATE`;
          const report = await this.prisma.client.dailyReport.findFirst({
            where: { id, status: 'EMPTY' },
          });
          return report && use(report);
        });
      const asking = await ofReport(async (report) => {
        const prepared = await this.drafter.prepare(report, null);
        if (prepared?.draft) await this.drafter.write(report, prepared.draft);
        return prepared?.asking ?? null;
      });
      if (asking === null) return;
      const draft = await this.drafter.ask(asking);
      if (draft.isFallback) fallbacks += 1;
      await ofReport((report) => this.drafter.write(report, draft));
    };
    const waiting = [...reports];
    const lane = async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        const report = next;
        await runWithAuditContext({ actorId: null, traceId: `draft-${report.id}`, ip: null }, () =>
          inOneGo(report),
        ).catch((error: unknown) => errors.push(error));
      }
    };
    await Promise.all(Array.from({ length: CHILDREN_AT_ONCE }, lane));
    if (errors.length > 0)
      throw new AggregateError(errors, `${errors.length} of ${reports.length} drafts failed`);
    if (fallbacks > 0) {
      this.logger.error(
        { tenantId, classroomId, date, fallbacks, reports: reports.length },
        'the model wrote no draft, so the template did',
      );
      throw new NonRetryableJobError(`${fallbacks} of ${reports.length} drafts fell back`);
    }
  }
}
