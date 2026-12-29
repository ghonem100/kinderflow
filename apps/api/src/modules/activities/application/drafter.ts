/**
 * Writes the draft of a day (KF-S4-RPT-002, KF-S5-AI-004): the standard template, or a
 * model where the owner has turned AI on. What a model did not write, the template does,
 * so that nobody waits for a draft.
 *
 * `prepare` and `store` are inside a unit of work with the child locked, for a report
 * that is not approved. `ask` is outside of any, between the two.
 */
import { Injectable } from '@nestjs/common';

import type { DailyReport } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { DayWriter, type DayText, type Reservation, type Writing } from '../../ai/index.ts';
import type { DaySnapshot } from '../domain/snapshot.ts';
import { templateDraft, titleOf, type ReportText } from '../domain/template-draft.ts';
import { DayReader } from './day-reader.ts';
import { ReportStore, type Content, type Draft } from './report-store.ts';

/** A draft that a model has yet to write. */
export interface Asking {
  readonly snapshot: DaySnapshot;
  readonly writing: Writing;
  readonly reservation: Reservation;
  /** In case the model writes nothing. */
  readonly fallback: Draft;
}
export type Prepared =
  | { readonly draft: Draft; readonly asking?: never }
  | { readonly asking: Asking; readonly draft?: never };

@Injectable()
export class ReportDrafter {
  constructor(
    private readonly prisma: PrismaService,
    private readonly days: DayReader,
    private readonly store: ReportStore,
    private readonly writer: DayWriter,
    private readonly audit: AuditWriter,
  ) {}

  /**
   * Null for a day without activities. When the quota is used up (BR-22), the schedule and
   * a report without a text take the template. Whoever wants a text anew is told.
   */
  async prepare(report: DailyReport, requestedBy: string | null): Promise<Prepared | null> {
    const { snapshot, hash, activityIds } = await this.days.snapshot(report);
    const text = templateDraft(snapshot);
    if (text === null) return null;
    const template: Draft = {
      source: 'TEMPLATE',
      text,
      inputHash: hash,
      activityIds,
      isFallback: false,
      by: null,
      took: null,
      requestedBy,
    };
    const writing = await this.writer.current();
    if (writing === null) return { draft: template };
    const { model, promptVersionId } = writing;
    const before = await this.writtenBefore(report, hash, writing);
    if (before)
      return {
        draft: { ...template, source: 'AI', text: before, by: { model, promptVersionId } },
      };
    const fallback = { ...template, isFallback: true };
    const reservation = await this.writer.reserve();
    if (reservation) return { asking: { snapshot, writing, reservation, fallback } };
    if (requestedBy === null || report.contentSource === null) return { draft: fallback };
    const { tokensLeft: left } = await this.writer.state();
    throw new AppError('AI_QUOTA_EXCEEDED', {
      status: 422,
      detail:
        `${left} tokens of the daily AI quota of this nursery are left, too few for a draft. ` +
        'It starts anew at midnight. The text stays as it was.',
    });
  }

  /** Never throws for what the model did or did not do. */
  async ask({ snapshot, writing, reservation, fallback }: Asking): Promise<Draft> {
    const written = await this.writer.write(snapshot, writing, reservation);
    if (written === null) return fallback;
    const { model, usage, latencyMs } = written;
    return {
      ...fallback,
      source: 'AI',
      isFallback: false,
      text: titled(titleOf(snapshot), written.text),
      by: { model, promptVersionId: writing.promptVersionId },
      took: { ...usage, latencyMs },
    };
  }

  /** What is there already stays as it is, with its version. */
  async write(report: DailyReport, draft: Draft): Promise<DailyReport> {
    const isCurrent =
      report.status === 'PENDING_REVIEW' &&
      report.contentSource === draft.source &&
      report.contentAr === draft.text.ar &&
      report.contentEn === draft.text.en;
    if (isCurrent) return report;
    const drafted = await this.store.draft(report, draft);
    await this.audit.write({
      action: 'REPORT-DRAFTED',
      entityType: 'daily_reports',
      entityId: report.id,
      branchId: report.branchId,
      before: { status: report.status, version: report.version },
      after: { status: drafted.status, version: drafted.version, source: draft.source },
      recordValues: ['status', 'version', 'source'],
    });
    return drafted;
  }

  /** The same day, prompt, model and languages: no reason to ask again. */
  private async writtenBefore(
    report: DailyReport,
    inputHash: string,
    { model, promptVersionId, language }: Writing,
  ): Promise<Content | null> {
    const found = await this.prisma.client.reportDraft.findFirst({
      where: {
        dailyReportId: report.id,
        source: 'AI',
        inputHash,
        model,
        promptVersionId,
        contentAr: language === 'EN' ? null : { not: null },
        contentEn: language === 'AR' ? null : { not: null },
      },
      orderBy: { id: 'desc' },
    });
    return found && { ar: found.contentAr, en: found.contentEn };
  }
}

const titled = (title: ReportText, { ar, en }: DayText): Content => ({
  ar: ar && `${title.ar}\n${ar}`,
  en: en && `${title.en}\n${en}`,
});
