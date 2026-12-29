'use client';

import { formatTime } from '@kf/i18n';
import { Badge, Button } from '@kf/ui';
import { ChevronRight, FileText, LogIn, LogOut, Pill } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Timeline } from '@/components/activity/timeline';
import { ApiErrorCard } from '@/components/api-error-card';
import { UnconfirmedIncidents } from '@/components/incidents/list';
import { shownIn } from '@/components/reports/content';
import type { PublishedReport } from '@/components/reports/data';
import { Gallery } from '@/components/reports/gallery';
import { useFeed, type FeedDay } from './data';
import { reportHref, useDayTitle } from './day-title';
import { DaySkeleton, FamilyChild } from './family-child';

/** The child's days, newest first (Design §09, §18). */
export function Feed() {
  const t = useTranslations('sections');
  return <FamilyChild title={t('feed')}>{({ id }) => <Days key={id} childId={id} />}</FamilyChild>;
}

function Days({ childId }: { childId: string }) {
  const t = useTranslations();
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useFeed(childId);
  const days = data?.pages.flatMap((page) => page.data);
  return (
    <>
      <UnconfirmedIncidents childId={childId} />
      {error ? (
        <div className="mb-4">
          <ApiErrorCard error={error} onRetry={() => void refetch()} />
        </div>
      ) : null}
      {days ? (
        days.length === 0 ? (
          <p className="text-secondary">{t('family.empty')}</p>
        ) : (
          <ol className="flex flex-col gap-8">
            {days.map((day) => (
              <li key={day.date}>
                <Day childId={childId} day={day} />
              </li>
            ))}
          </ol>
        )
      ) : error ? null : (
        <div role="status" aria-label={t('shell.loading')}>
          <DaySkeleton />
        </div>
      )}
      {hasNextPage ? (
        <Button
          variant="secondary"
          className="mt-6"
          loading={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {t('family.older')}
        </Button>
      ) : null}
    </>
  );
}

function Day({ childId, day }: { childId: string; day: FeedDay }) {
  const t = useTranslations('family');
  const locale = useLocale();
  const title = useDayTitle();
  const { attendance, medications, report, timezone: timeZone } = day;
  const clock = (moment: string) => formatTime(moment, locale, { timeZone });
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-h3 font-semibold">{title(day.date, timeZone)}</h2>
      {attendance.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {attendance.map(({ direction, occurred_at }) => (
            <li key={occurred_at}>
              {direction === 'CHECK_IN' ? (
                <Badge tone="success" icon={LogIn}>
                  {t('arrived', { time: clock(occurred_at) })}
                </Badge>
              ) : (
                <Badge tone="info" icon={LogOut}>
                  {t('left', { time: clock(occurred_at) })}
                </Badge>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {medications.map((dose) => (
        <div
          key={dose.id}
          className="flex gap-3 rounded-lg border border-default bg-surface p-4 shadow-1"
        >
          <Pill aria-hidden className="mt-1 size-5 shrink-0 text-secondary" />
          <div className="min-w-0">
            <p className="font-medium">
              {t.rich('dose', {
                medicine: () => <bdi>{dose.medication_name}</bdi>,
                amount: () => <bdi>{dose.dose}</bdi>,
              })}
            </p>
            {dose.note ? <p dir="auto">{dose.note}</p> : null}
            <p className="text-body-sm text-secondary">
              {t('doseBy', { time: clock(dose.given_at), name: dose.given_by.display_name })}
            </p>
          </div>
        </div>
      ))}
      {report ? <DayReport childId={childId} report={report} /> : null}
      {report ? null : <p className="text-secondary">{t('notYet')}</p>}
    </section>
  );
}

function DayReport({ childId, report }: { childId: string; report: PublishedReport }) {
  const t = useTranslations();
  return (
    <>
      {report.activities.length > 0 ? (
        <div className="rounded-lg border border-default bg-surface p-4 shadow-1">
          <Timeline activities={report.activities} timeZone={report.timezone} />
        </div>
      ) : null}
      <Gallery photos={report.media} label={t('reports.photos')} />
      <ReportCard
        childId={childId}
        report={report}
        title={<h3 className="text-h3 font-semibold">{t('family.reportReady')}</h3>}
      />
    </>
  );
}

/** The report in short. The whole card opens it. */
export function ReportCard({
  childId,
  report,
  title,
}: {
  childId: string;
  report: PublishedReport;
  title: React.ReactNode;
}) {
  const t = useTranslations();
  const { language, text } = shownIn(report.content, useLocale());
  return (
    <div className="relative flex items-start gap-3 rounded-lg border border-default bg-surface p-4 shadow-1">
      <FileText aria-hidden className="mt-1 size-5 shrink-0 text-primary-600" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {title}
        <p
          lang={language}
          dir={language === 'ar' ? 'rtl' : 'ltr'}
          className="line-clamp-3 whitespace-pre-line"
        >
          {text}
        </p>
        {report.teacher_name ? (
          <p className="text-body-sm text-secondary">
            {t('reports.signed', { name: report.teacher_name })}
          </p>
        ) : null}
        <Link
          href={reportHref(childId, report.date)}
          className="focus-ring mt-1 self-start rounded-sm font-medium text-primary-600 after:absolute after:inset-0"
        >
          {t('family.openReport')}
        </Link>
      </div>
      <ChevronRight
        aria-hidden
        className="size-5 shrink-0 self-center text-secondary rtl:rotate-180"
      />
    </div>
  );
}
