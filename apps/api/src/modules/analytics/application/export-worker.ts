/** Makes the file of an export (KF-S7-ANLY-005). Worker process, in a queue of its own. */
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { ExportFormat } from '@kf/contracts';
import type { Job } from 'bullmq';

import { runWithAuditContext } from '../../../shared-kernel/audit/audit-context.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { TABLE_FILES } from '../../../shared-kernel/files/table.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { isFinalAttempt } from '../../../shared-kernel/queue/queue-policy.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import { isoDay } from '../../../shared-kernel/time/calendar.ts';
import { MadeFiles } from '../../media/index.ts';
import type { AnyExportKind } from '../domain/exports.ts';
import { ExportTables } from './export-tables.ts';
import { EXPORTS_QUEUE, type ExportJob } from './exports.service.ts';

@Injectable()
export class ExportWorker implements OnApplicationBootstrap {
  constructor(
    private readonly queues: QueueRegistry,
    private readonly prisma: PrismaService,
    private readonly files: MadeFiles,
    private readonly tables: ExportTables,
    private readonly outbox: Outbox,
    private readonly audit: AuditWriter,
  ) {}

  onApplicationBootstrap(): void {
    this.queues.registerWorker(
      EXPORTS_QUEUE,
      async (job: Job<ExportJob>) => {
        try {
          await this.make(job.data);
        } catch (error) {
          if (isFinalAttempt(job, error)) await this.giveUp(job.data);
          throw error;
        }
      },
      { concurrency: 1 },
    );
  }

  async make({ tenantId, exportId }: ExportJob): Promise<void> {
    const db = this.prisma.client;
    const found = await this.prisma.unitOfWork(tenantId, async () => {
      const row = await db.dataExport.findFirst({ where: { id: exportId, status: 'pending' } });
      const file = row && (await this.files.announced(row.mediaId));
      return file ? { row, file } : null;
    });
    if (!found) return;
    const { row, file } = found;
    const kind = row.kind as AnyExportKind;
    const table = await this.tables.of(tenantId, row);
    const bytes = TABLE_FILES[row.format as ExportFormat].write(table);
    await this.files.write(file, bytes);
    const context = { actorId: null, traceId: `export-${exportId}`, ip: null };
    await runWithAuditContext(context, () =>
      this.prisma.unitOfWork(tenantId, async () => {
        if (!(await this.files.ready(file, bytes))) return;
        const rowCount = table.rows.length;
        await db.dataExport.updateMany({
          where: { id: exportId },
          data: { status: 'ready', rowCount },
        });
        await this.outbox.publish('DataExported', {
          export_id: exportId,
          kind,
          requested_by: row.requestedBy,
        });
        const after = {
          state: 'completed',
          kind,
          format: row.format,
          from: isoDay(row.fromDay),
          to: isoDay(row.toDay),
          requested_by: row.requestedBy,
          row_count: rowCount,
        };
        await this.audit.write({
          action: 'SEC-DATA-001',
          entityType: 'data_exports',
          entityId: exportId,
          branchId: row.branchId,
          after,
          recordValues: Object.keys(after),
        });
      }),
    );
  }

  private async giveUp({ tenantId, exportId }: ExportJob): Promise<void> {
    await this.prisma.unitOfWork(tenantId, () =>
      this.prisma.client.dataExport.updateMany({
        where: { id: exportId, status: 'pending' },
        data: { status: 'failed' },
      }),
    );
  }
}
