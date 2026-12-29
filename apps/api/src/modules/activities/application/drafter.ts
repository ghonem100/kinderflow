/** Writes the draft of a day (KF-S4-RPT-002). Sprint 5 puts a model beside the template. */
import { Injectable } from '@nestjs/common';

import type { DailyReport } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { templateDraft } from '../domain/template-draft.ts';
import { DayReader } from './day-reader.ts';
import { ReportStore } from './report-store.ts';

@Injectable()
export class ReportDrafter {
  constructor(
    private readonly days: DayReader,
    private readonly store: ReportStore,
    private readonly audit: AuditWriter,
  ) {}

  /**
   * Inside a unit of work with the child locked, for a report that is not approved. A day
   * without activities, or whose draft is up to date, stays as it is.
   */
  async draft(report: DailyReport, requestedBy: string | null): Promise<DailyReport> {
    const { snapshot, hash } = await this.days.snapshot(report);
    const text = templateDraft(snapshot);
    if (text === null) return report;
    const isCurrent =
      report.status === 'PENDING_REVIEW' &&
      report.contentSource === 'TEMPLATE' &&
      report.contentAr === text.ar &&
      report.contentEn === text.en;
    if (isCurrent) return report;
    const drafted = await this.store.draft(report, { text, inputHash: hash, requestedBy });
    await this.audit.write({
      action: 'REPORT-DRAFTED',
      entityType: 'daily_reports',
      entityId: report.id,
      branchId: report.branchId,
      before: { status: report.status, version: report.version },
      after: { status: drafted.status, version: drafted.version },
      recordValues: ['status', 'version'],
    });
    return drafted;
  }
}
