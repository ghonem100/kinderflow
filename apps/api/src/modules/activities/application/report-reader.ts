/** Reports as staff and as families read them (KF-S4-RPT-003, -004). */
import { Injectable } from '@nestjs/common';

import type { DailyReport, Prisma, ReportDraft } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { UserNames } from '../../iam/index.ts';
import { DayWriter } from '../../ai/index.ts';
import { DayReader } from './day-reader.ts';
import { DayMedia, type ReportPhotos } from './day-media.ts';
import { EntryReader, type EntryRead, type EntryRow } from './entries.ts';
import { opensOf } from './report-store.ts';

export const WITH_PLACE = {
  child: { select: { id: true, nameAr: true, nameEn: true } },
  branch: { select: { timezone: true } },
} satisfies Prisma.DailyReportInclude;
export type ReportRow = Prisma.DailyReportGetPayload<{ include: typeof WITH_PLACE }>;

export interface ReportSummary {
  readonly id: string;
  readonly report: ReportRow;
  /** Oldest first. */
  readonly entries: readonly EntryRow[];
  /** When the caller opened the text as it is now. */
  readonly openedAt: string | null;
}
/** All that a family gets, before and after the approval. */
export interface FamilyReport {
  readonly report: ReportRow;
  readonly entries: readonly EntryRow[];
  readonly teacherName: string | null;
  readonly photos: ReportPhotos;
}
/** What asking for a draft does now, and what the last one was made of. */
export interface Drafting {
  readonly usesAi: boolean;
  readonly canRedraft: boolean;
  readonly draftsLeft: number | null;
  readonly isFallback: boolean;
  readonly activityIds: readonly string[];
}
export interface ReportDetail extends ReportSummary {
  readonly isStale: boolean;
  readonly drafting: Drafting;
  readonly approver: { readonly id: string; readonly name: string } | null;
  readonly activities: readonly EntryRead[];
  readonly preview: FamilyReport | null;
}

@Injectable()
export class ReportReader {
  constructor(
    private readonly prisma: PrismaService,
    private readonly days: DayReader,
    private readonly entries: EntryReader,
    private readonly users: UserNames,
    private readonly media: DayMedia,
    private readonly writer: DayWriter,
  ) {}

  /** All inside a unit of work, for reports that the caller was shown to reach. */
  async summaries(access: Access, reports: readonly ReportRow[]): Promise<ReportSummary[]> {
    const entriesOf = await this.days.entries(reports);
    return reports.map((report) => ({
      id: report.id,
      report,
      entries: entriesOf(report),
      openedAt: opensOf(report)[access.userId] ?? null,
    }));
  }

  async detail(access: Access, id: string): Promise<ReportDetail> {
    const report = await this.prisma.client.dailyReport.findFirstOrThrow({
      where: { id },
      include: WITH_PLACE,
    });
    const [summary] = await this.summaries(access, [report]);
    const [family] = await this.family([report]);
    const last = await this.prisma.client.reportDraft.findFirst({
      where: { dailyReportId: report.id },
      orderBy: { id: 'desc' },
    });
    const approver = report.approvedBy && {
      id: report.approvedBy,
      name: family!.teacherName ?? '',
    };
    return {
      ...summary!,
      isStale: await this.isStale(report, last),
      drafting: await this.drafting(summary!, last),
      approver: approver || null,
      activities: await this.entries.read(access, summary!.entries),
      preview: hasText(report) ? family! : null,
    };
  }

  /** The preview of a teacher and the report of a family are both made here. */
  async family(reports: readonly ReportRow[]): Promise<FamilyReport[]> {
    const entriesOf = await this.days.entries(reports);
    const names = await this.users.of(
      reports.flatMap(({ approvedBy }) => (approvedBy === null ? [] : [approvedBy])),
    );
    const photos = await this.media.ofReports(
      reports.map((report) => ({ report, entries: entriesOf(report) })),
    );
    return reports.map((report, i) => ({
      report,
      entries: entriesOf(report),
      photos: photos[i]!,
      teacherName: (report.approvedBy && names.get(report.approvedBy)) || null,
    }));
  }

  /** The day changed after its last draft. An approved day cannot. */
  private async isStale(report: DailyReport, last: ReportDraft | null): Promise<boolean> {
    if (!hasText(report) || report.approvedAt !== null) return false;
    return last !== null && last.inputHash !== (await this.days.snapshot(report)).hash;
  }

  private async drafting(
    { report, entries }: ReportSummary,
    last: ReportDraft | null,
  ): Promise<Drafting> {
    const { isOn, draftsLeft } = await this.writer.state();
    return {
      usesAi: isOn,
      // The first draft always comes, from the template if need be.
      canRedraft:
        report.approvedAt === null &&
        entries.length > 0 &&
        (draftsLeft !== 0 || report.contentSource === null),
      draftsLeft,
      isFallback: isOn && (last?.isFallback ?? false),
      activityIds: last?.activityIds ?? [],
    };
  }
}

export const hasText = ({ contentSource }: Pick<DailyReport, 'contentSource'>): boolean =>
  contentSource !== null;
