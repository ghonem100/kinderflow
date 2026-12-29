/**
 * Published reports as a file (KF-S4-RPT-005; SEC-DATA-001). The request is written down,
 * the worker makes the file, and only the person who asked can download it.
 */
import { Injectable } from '@nestjs/common';

import type { MediaAsset } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import type { TenantJobData } from '../../../shared-kernel/tenancy/worker-tenancy.ts';
import { DAY_MS, dayOf } from '../../../shared-kernel/time/calendar.ts';
import { MadeFiles, MediaOwners } from '../../media/index.ts';

export const EXPORTS_QUEUE = 'exports';
const REPORT_EXPORT = 'report_export';
const MAX_DAYS = 92;

export interface ExportFilter {
  readonly from: string;
  /** Included. */
  readonly to: string;
  readonly branch_id: string | null;
}
export interface ExportJob extends TenantJobData {
  readonly mediaId: string;
  readonly requestedBy: string;
  readonly filter: ExportFilter;
}

@Injectable()
export class ReportExports {
  constructor(
    owners: MediaOwners,
    private readonly prisma: PrismaService,
    private readonly files: MadeFiles,
    private readonly queues: QueueRegistry,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {
    owners.register(REPORT_EXPORT, {
      create: 'analytics:export',
      read: 'analytics:export',
      mayAdd: () =>
        Promise.reject(
          new AppError('VALIDATION_FAILED', {
            errors: [
              { pointer: '/owner_type', code: 'not_allowed', message: 'nobody uploads an export' },
            ],
          }),
        ),
      // Its owner is the person who asked, who has to be somebody who may ask.
      sight: (access, { ownerId }) =>
        Promise.resolve(
          access.tenant && ownerId === access.userId
            ? { branchId: null, childIds: [], consented: true }
            : null,
        ),
      removed: () => Promise.resolve(),
    });
  }

  async request(
    tenantId: string,
    access: Access,
    filter: ExportFilter,
    requestKey: string,
  ): Promise<MediaAsset> {
    const days = (dayOf(filter.to).getTime() - dayOf(filter.from).getTime()) / DAY_MS + 1;
    const wrong = (code: string, message: string) => ({ pointer: '/to', code, message });
    if (days < 1) requireValid(wrong('too_early', 'must not be before from'));
    if (days > MAX_DAYS) requireValid(wrong('too_late', `at most ${MAX_DAYS} days in all`));
    const row = await this.prisma.unitOfWork(tenantId, async () => {
      const { branch_id: branchId } = filter;
      if (branchId !== null) {
        const known = await this.prisma.client.branch.count({ where: { id: branchId } });
        if (known === 0) throw await this.tripwire.notFound('branches', branchId);
      }
      const { row: file, isNew } = await this.files.announce({
        ownerType: REPORT_EXPORT,
        ownerId: access.userId,
        filename: `daily-reports_${filter.from}_${filter.to}.csv`,
        mime: 'text/csv',
        requestKey,
      });
      if (isNew) {
        const after = { state: 'requested', kind: 'daily_reports', ...filter };
        await this.audit.write({
          action: 'SEC-DATA-001',
          entityType: 'media_assets',
          entityId: file.id,
          branchId,
          after,
          recordValues: Object.keys(after),
        });
      }
      return file;
    });
    // One job for one file. A repeated request brings back a job that got lost.
    if (row.status === 'PROCESSING')
      await this.queues
        .queue<ExportJob>(EXPORTS_QUEUE)
        .add(
          'daily-reports',
          { tenantId, mediaId: row.id, requestedBy: access.userId, filter },
          { jobId: row.id, removeOnComplete: true },
        );
    return row;
  }
}
