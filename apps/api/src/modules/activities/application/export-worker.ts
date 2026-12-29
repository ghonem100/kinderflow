/** Makes the file of an export (KF-S4-RPT-005). Worker process, in a queue of its own. */
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job } from 'bullmq';

import { runWithAuditContext } from '../../../shared-kernel/audit/audit-context.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import { dayOf, isoDay } from '../../../shared-kernel/time/calendar.ts';
import { UserNames } from '../../iam/index.ts';
import { MadeFiles } from '../../media/index.ts';
import { csvOf } from '../domain/report-csv.ts';
import { EXPORTS_QUEUE, type ExportFilter, type ExportJob } from './report-exports.ts';

const HEAD = [
  'date',
  'child_ar',
  'child_en',
  'branch_ar',
  'branch_en',
  'classroom_ar',
  'classroom_en',
  'report_ar',
  'report_en',
  'approved_by',
  'approved_at',
  'published_at',
];
const AT_ONCE = 500;

@Injectable()
export class ExportWorker implements OnApplicationBootstrap {
  constructor(
    private readonly queues: QueueRegistry,
    private readonly prisma: PrismaService,
    private readonly files: MadeFiles,
    private readonly users: UserNames,
    private readonly outbox: Outbox,
    private readonly audit: AuditWriter,
  ) {}

  onApplicationBootstrap(): void {
    this.queues.registerWorker(EXPORTS_QUEUE, ({ data }: Job<ExportJob>) => this.make(data), {
      concurrency: 1,
    });
  }

  async make({ tenantId, mediaId, requestedBy, filter }: ExportJob): Promise<void> {
    const file = await this.prisma.unitOfWork(tenantId, () => this.files.announced(mediaId));
    if (!file) return;
    const rows = await this.rows(tenantId, filter);
    const bytes = csvOf(HEAD, rows);
    await this.files.write(file, bytes);
    const context = { actorId: null, traceId: `export-${mediaId}`, ip: null };
    await runWithAuditContext(context, () =>
      this.prisma.unitOfWork(tenantId, async () => {
        if (!(await this.files.ready(file, bytes))) return;
        await this.outbox.publish('ReportsExported', {
          media_id: mediaId,
          requested_by: requestedBy,
          ...filter,
          report_count: rows.length,
        });
        const after = {
          state: 'completed',
          kind: 'daily_reports',
          ...filter,
          requested_by: requestedBy,
          report_count: rows.length,
        };
        await this.audit.write({
          action: 'SEC-DATA-001',
          entityType: 'media_assets',
          entityId: mediaId,
          branchId: filter.branch_id,
          after,
          recordValues: Object.keys(after),
        });
      }),
    );
  }

  /** Only what a person approved (BR-13), oldest first. */
  private async rows(
    tenantId: string,
    { from, to, branch_id: branchId }: ExportFilter,
  ): Promise<(string | null)[][]> {
    const rows: (string | null)[][] = [];
    for (let after: string | null = null; ;) {
      const page = await this.prisma.unitOfWork(tenantId, async () => {
        const reports = await this.prisma.client.dailyReport.findMany({
          where: {
            status: 'PUBLISHED',
            date: { gte: dayOf(from), lte: dayOf(to) },
            ...(branchId !== null && { branchId }),
            ...(after !== null && { id: { gt: after } }),
          },
          include: {
            child: { select: { nameAr: true, nameEn: true } },
            branch: { select: { nameAr: true, nameEn: true } },
            classroom: { select: { nameAr: true, nameEn: true } },
          },
          orderBy: { id: 'asc' },
          take: AT_ONCE,
        });
        const names = await this.users.of(reports.map((report) => report.approvedBy!));
        return reports.map((report) => ({ report, approver: names.get(report.approvedBy!) }));
      });
      for (const { report, approver } of page)
        rows.push([
          isoDay(report.date),
          ...[report.child, report.branch, report.classroom].flatMap((it) => [
            it.nameAr,
            it.nameEn,
          ]),
          report.contentAr,
          report.contentEn,
          approver ?? null,
          report.approvedAt!.toISOString(),
          report.publishedAt!.toISOString(),
        ]);
      after = page.at(-1)?.report.id ?? null;
      if (page.length < AT_ONCE) break;
    }
    return rows.sort(([a], [b]) => (a! < b! ? -1 : a! > b! ? 1 : 0));
  }
}
