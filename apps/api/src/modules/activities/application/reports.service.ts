/** The review of daily reports (KF-S4-RPT-003; BR-13, UXD-04). */
import { Injectable } from '@nestjs/common';
import type { ReportStatus } from '@kf/contracts';

import type { DailyReport } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireVersion } from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { dayOf, isoDay } from '../../../shared-kernel/time/calendar.ts';
import { ChildAccess, type ChildRow } from '../../children/index.ts';
import { requireNotApproved, requireStep } from '../domain/report-state.ts';
import { ReportDrafter, type Asking } from './drafter.ts';
import {
  hasText,
  ReportReader,
  WITH_PLACE,
  type ReportDetail,
  type ReportSummary,
} from './report-reader.ts';
import { opensOf, ReportStore, type Content } from './report-store.ts';

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly reader: ReportReader,
    private readonly store: ReportStore,
    private readonly drafter: ReportDrafter,
    private readonly outbox: Outbox,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  list(
    tenantId: string,
    access: Access,
    filter: {
      readonly date: string;
      readonly classroomId?: string | undefined;
      readonly status?: ReportStatus | undefined;
    },
    { after, take }: Keyset,
  ): Promise<ReportSummary[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const reports = await this.prisma.client.dailyReport.findMany({
        where: {
          date: dayOf(filter.date),
          child: this.children.staffScope(access),
          ...(filter.classroomId !== undefined && { classroomId: filter.classroomId }),
          ...(filter.status !== undefined && { status: filter.status }),
          ...(after === null ? {} : { id: { gt: after } }),
        },
        include: WITH_PLACE,
        orderBy: { id: 'asc' },
        take,
      });
      return this.reader.summaries(access, reports);
    });
  }

  get(tenantId: string, access: Access, id: string): Promise<ReportDetail> {
    return this.prisma.unitOfWork(tenantId, async () => {
      await this.find(access, id);
      return this.reader.detail(access, id);
    });
  }

  edit(
    tenantId: string,
    access: Access,
    id: string,
    version: number,
    content: Content,
  ): Promise<ReportDetail> {
    return this.change(tenantId, access, id, version, async (report) => {
      if (!hasText(report)) throw new AppError('STATE_TRANSITION_INVALID');
      const isSame = report.contentAr === content.ar && report.contentEn === content.en;
      if (isSame && report.status === 'PENDING_REVIEW') return;
      const edited = await this.store.edit(report, content, access.userId);
      await this.audited('REPORT-EDITED', report, edited);
    });
  }

  /**
   * When a model writes, the day is let go of meanwhile. A report that somebody changed in
   * that time stays as they left it, and the caller is told.
   */
  async requestDraft(
    tenantId: string,
    access: Access,
    id: string,
    version: number,
  ): Promise<ReportDetail> {
    let asking: Asking | undefined;
    const detail = await this.change(tenantId, access, id, version, async (report) => {
      const prepared = await this.drafter.prepare(report, access.userId);
      if (prepared?.draft) await this.drafter.write(report, prepared.draft);
      asking = prepared?.asking;
    });
    if (asking === undefined) return detail;
    const draft = await this.drafter.ask(asking);
    return this.change(tenantId, access, id, version, async (report) => {
      await this.drafter.write(report, draft);
    });
  }

  /** Counts for the text as it is now, and is not needed for one that is approved. */
  open(tenantId: string, access: Access, id: string): Promise<ReportDetail> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const { report } = await this.hold(access, id);
      if (!hasText(report)) throw new AppError('STATE_TRANSITION_INVALID');
      if (report.approvedAt === null) await this.store.open(report, access.userId);
      return this.reader.detail(access, id);
    });
  }

  /** The only way to the family. */
  approve(tenantId: string, access: Access, id: string, version: number): Promise<ReportDetail> {
    return this.change(tenantId, access, id, version, async (report, child) => {
      requireStep(report.status, 'APPROVED');
      if (opensOf(report)[access.userId] === undefined && (await this.mustBeOpened()))
        throw new AppError('REPORT_NOT_OPENED');
      const published = await this.store.approve(report, access);
      const about = {
        child_id: report.childId,
        branch_id: report.branchId,
        report_id: report.id,
        date: isoDay(report.date),
      };
      await this.outbox.publish('ReportApproved', about);
      await this.outbox.publish('ReportPublished', about);
      await this.audited(
        access.rolesAt(child).has('TEACHER') ? 'REPORT-APPROVED' : 'REPORT-APPROVED-FOR-TEACHER',
        report,
        published,
      );
      await this.audited('REPORT-PUBLISHED', report, published);
    });
  }

  reject(
    tenantId: string,
    access: Access,
    id: string,
    version: number,
    note: string,
  ): Promise<ReportDetail> {
    return this.change(tenantId, access, id, version, async (report) => {
      if (report.status !== 'PENDING_REVIEW') throw new AppError('STATE_TRANSITION_INVALID');
      const rejected = await this.store.reject(report, note, access);
      await this.audited('REPORT-REJECTED', report, rejected);
    });
  }

  private change(
    tenantId: string,
    access: Access,
    id: string,
    version: number,
    make: (report: DailyReport, child: ChildRow) => Promise<void>,
  ): Promise<ReportDetail> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const { report, child } = await this.hold(access, id);
      requireNotApproved(report.status);
      requireVersion(report, version);
      await make(report, child);
      return this.reader.detail(access, id);
    });
  }

  /** With the child locked: no activity and no other decision comes in between. */
  private async hold(access: Access, id: string) {
    const { childId } = await this.find(access, id);
    const child = await this.children.lock(access, childId);
    return { report: await this.find(access, id), child };
  }

  private async find(access: Access, id: string): Promise<DailyReport> {
    const report = await this.prisma.client.dailyReport.findFirst({
      where: { id, child: this.children.staffScope(access) },
    });
    if (report) return report;
    const exists = await this.prisma.client.dailyReport.count({ where: { id } });
    throw exists > 0
      ? await this.tripwire.outOfScope('daily_reports', id)
      : await this.tripwire.notFound('daily_reports', id);
  }

  private async mustBeOpened(): Promise<boolean> {
    const settings = await this.prisma.client.tenantSettings.findFirst({
      select: { requireReportOpen: true },
    });
    return settings?.requireReportOpen ?? true;
  }

  /** The text itself stays out of the log. That it changed does not. */
  private audited(action: string, before: DailyReport, after: DailyReport): Promise<void> {
    const trace = (report: DailyReport) => ({
      status: report.status,
      version: report.version,
      content_ar: report.contentAr,
      content_en: report.contentEn,
      review_note: report.reviewNote,
    });
    return this.audit.write({
      action,
      entityType: 'daily_reports',
      entityId: after.id,
      branchId: after.branchId,
      before: trace(before),
      after: trace(after),
      recordValues: ['status', 'version'],
    });
  }
}
