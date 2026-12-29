/**
 * Everything that changes a report (BR-13; KF-S4-RPT-001). `approve` is the only way to
 * PUBLISHED, and it takes the person who approves.
 * `test/report-publication.test.mjs` proves that there is no other: read it before you
 * write to `daily_reports` anywhere else.
 *
 * All inside a unit of work with the child locked, so a version cannot change between
 * reading and writing. The version still counts, for the screens.
 */
import { Injectable } from '@nestjs/common';

import type { DailyReport, Prisma } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireWritten } from '../../../shared-kernel/database/versioned.ts';
import { requireStep } from '../domain/report-state.ts';

export interface Content {
  readonly ar: string | null;
  readonly en: string | null;
}
export interface Draft {
  readonly source: 'TEMPLATE' | 'AI';
  readonly text: Content;
  readonly inputHash: string;
  /** What it tells, oldest first. */
  readonly activityIds: readonly string[];
  /** AI was asked for, and the template wrote it. */
  readonly isFallback: boolean;
  /** Who wrote it. Null for the template. */
  readonly by: { readonly model: string; readonly promptVersionId: string } | null;
  /** What it took. Null for the template, and for one that was written before. */
  readonly took: {
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly latencyMs: number;
  } | null;
  /** Null when the schedule asked for it. */
  readonly requestedBy: string | null;
}
type Change = Omit<
  Prisma.DailyReportUncheckedUpdateManyInput,
  'status' | 'version' | 'publishedAt'
>;

@Injectable()
export class ReportStore {
  constructor(private readonly prisma: PrismaService) {}

  /** A draft always waits for a person. The text it replaces is forgotten, and who read it. */
  async draft(report: DailyReport, draft: Draft): Promise<DailyReport> {
    const { source, text, inputHash, isFallback, by } = draft;
    const last = await this.prisma.client.reportDraft.findFirst({
      where: { dailyReportId: report.id },
      orderBy: { id: 'desc' },
    });
    const isLast =
      last !== null &&
      last.source === source &&
      last.inputHash === inputHash &&
      last.isFallback === isFallback &&
      last.contentAr === text.ar &&
      last.contentEn === text.en;
    if (!isLast)
      await this.prisma.client.reportDraft.create({
        data: {
          tenantId: report.tenantId,
          dailyReportId: report.id,
          source,
          contentAr: text.ar,
          contentEn: text.en,
          inputHash,
          activityIds: [...draft.activityIds],
          isFallback,
          model: by?.model ?? null,
          promptVersionId: by?.promptVersionId ?? null,
          ...draft.took,
          requestedBy: draft.requestedBy,
        },
      });
    const started = report.status === 'EMPTY' ? await this.step(report, 'DRAFTING') : report;
    const change = {
      contentAr: text.ar,
      contentEn: text.en,
      contentSource: source,
      opens: {},
    };
    return started.status === 'DRAFTING'
      ? this.step(started, 'PENDING_REVIEW', change)
      : this.write(started, change);
  }

  /** The editor has seen what they wrote. Everybody else has to look again. */
  async edit(report: DailyReport, content: Content, editor: string): Promise<DailyReport> {
    const seen = opensOf(report)[editor];
    const change = {
      contentAr: content.ar,
      contentEn: content.en,
      contentSource: 'EDITED' as const,
      opens: seen === undefined ? {} : { [editor]: seen },
    };
    return report.status === 'PENDING_REVIEW'
      ? this.write(report, change)
      : this.step(report, 'PENDING_REVIEW', change);
  }

  reject(report: DailyReport, note: string, by: Access): Promise<DailyReport> {
    return this.step(report, 'DRAFTING', {
      reviewNote: note,
      rejectedBy: by.userId,
      rejectedAt: new Date(),
      opens: {},
    });
  }

  /** UXD-04. Reading is no change of the report, so its version stays. */
  async open(report: DailyReport, reader: string): Promise<DailyReport> {
    const opens = opensOf(report);
    if (opens[reader] !== undefined) return report;
    await this.prisma.client.dailyReport.updateMany({
      where: { id: report.id },
      data: { opens: { ...opens, [reader]: new Date().toISOString() } },
    });
    return this.get(report.id);
  }

  /** Approval and publication are one step for the nursery, and two in the books. */
  async approve(report: DailyReport, approver: Access): Promise<DailyReport> {
    const now = new Date();
    const approved = await this.step(report, 'APPROVED', {
      approvedBy: approver.userId,
      approvedAt: now,
    });
    return this.publish(approved, now);
  }

  private publish(approved: DailyReport, publishedAt: Date): Promise<DailyReport> {
    requireStep(approved.status, 'PUBLISHED');
    return this.update(approved, { status: 'PUBLISHED', publishedAt });
  }

  private step(
    report: DailyReport,
    to: 'DRAFTING' | 'PENDING_REVIEW' | 'APPROVED',
    change: Change = {},
  ): Promise<DailyReport> {
    requireStep(report.status, to);
    return this.update(report, { ...change, status: to, version: { increment: 1 } });
  }

  private write(report: DailyReport, change: Change): Promise<DailyReport> {
    return this.update(report, { ...change, version: { increment: 1 } });
  }

  private async update(
    { id, version }: DailyReport,
    data: Prisma.DailyReportUncheckedUpdateManyInput,
  ): Promise<DailyReport> {
    const { count } = await this.prisma.client.dailyReport.updateMany({
      where: { id, version },
      data,
    });
    requireWritten(count);
    return this.get(id);
  }

  private get(id: string): Promise<DailyReport> {
    return this.prisma.client.dailyReport.findFirstOrThrow({ where: { id } });
  }
}

/** Who opened the text as it is now, and when. */
export const opensOf = ({ opens }: Pick<DailyReport, 'opens'>): Readonly<Record<string, string>> =>
  opens as Record<string, string>;
