import type { components } from '@kf/contracts';

import { isoDay } from '../../../shared-kernel/time/calendar.ts';
import type { EntryRow } from '../application/entries.ts';
import type { FamilyReport, ReportDetail, ReportSummary } from '../application/report-reader.ts';
import { missingFrom } from '../domain/coverage.ts';
import { entryView, nameOf } from './views.ts';

type Schemas = components['schemas'];

const instantOrNull = (at: Date | null): string | null => at?.toISOString() ?? null;

export const summaryView = ({
  report,
  entries,
  openedAt,
}: ReportSummary): Schemas['DailyReportSummary'] => ({
  id: report.id,
  child: { id: report.child.id, name: nameOf(report.child) },
  classroom_id: report.classroomId,
  date: isoDay(report.date),
  status: report.status,
  // Until Sprint 5 nothing else writes a draft.
  content_source: report.contentSource as Schemas['DailyReportSummary']['content_source'],
  coverage: {
    activity_count: entries.length,
    missing: missingFrom(entries.map(({ type }) => type)),
  },
  opened_at: openedAt,
  review_note: report.reviewNote,
  approved_at: instantOrNull(report.approvedAt),
  published_at: instantOrNull(report.publishedAt),
  version: report.version,
});

export const reportView = (detail: ReportDetail): Schemas['DailyReport'] => ({
  ...summaryView(detail),
  content: detail.preview && contentOf(detail.preview),
  is_stale: detail.isStale,
  approved_by: detail.approver && {
    id: detail.approver.id,
    display_name: detail.approver.name,
  },
  activities: detail.activities.map(entryView),
  preview: detail.preview && publishedView(detail.preview),
});

const contentOf = ({ report }: FamilyReport): Schemas['ReportContent'] => ({
  ar: report.contentAr,
  en: report.contentEn,
});

/** A report as the family sees it: no state, no draft, no note of a reviewer (FL-10). */
export const publishedView = (family: FamilyReport): Schemas['PublishedReport'] => ({
  id: family.report.id,
  child: { id: family.report.child.id, name: nameOf(family.report.child) },
  date: isoDay(family.report.date),
  timezone: family.report.branch.timezone,
  content: contentOf(family),
  teacher_name: family.teacherName,
  activities: family.entries.map(publishedActivityView),
  media: [],
  published_at: instantOrNull(family.report.publishedAt),
});

const publishedActivityView = (entry: EntryRow): Schemas['PublishedActivity'] => ({
  id: entry.id,
  type: entry.type,
  payload: entry.payload as Schemas['ActivityPayload'],
  payload_version: entry.payloadVersion,
  occurred_at: entry.occurredAt.toISOString(),
  media: [],
});
