'use client';

import { formatDate } from '@kf/i18n';
import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { ApiErrorCard } from '@/components/api-error-card';
import { PagedList } from '@/components/paged-list';
import { ReportView } from '@/components/reports/report-view';
import { ApiError } from '@/lib/api/error';
import { useArchive, useDayReport } from './data';
import { useDayTitle } from './day-title';
import { DaySkeleton, FamilyChild } from './family-child';
import { ReportCard } from './feed';

/** Every published report of a child (Design §09, the report archive). */
export function Archive() {
  const t = useTranslations('sections');
  return (
    <FamilyChild title={t('reports')}>{({ id }) => <Reports key={id} childId={id} />}</FamilyChild>
  );
}

function Reports({ childId }: { childId: string }) {
  const t = useTranslations('family');
  const title = useDayTitle();
  return (
    <PagedList query={useArchive(childId)} empty={t('noReports')}>
      {(report) => (
        <li key={report.id} className="lg:col-span-2">
          <ReportCard
            childId={childId}
            report={report}
            title={<h2 className="text-h3 font-semibold">{title(report.date, report.timezone)}</h2>}
          />
        </li>
      )}
    </PagedList>
  );
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** One day's report. Without a day in the address there is nothing to show. */
export function FamilyReport({ childId }: { childId: string }) {
  const t = useTranslations('family');
  const date = useSearchParams().get('date') ?? '';
  return (
    <div className="mx-auto flex w-full max-w-form flex-col gap-4">
      <Link
        href="/parent/reports"
        className="focus-ring inline-flex min-h-touch items-center gap-1 self-start rounded-md font-medium text-primary-600"
      >
        <ChevronLeft aria-hidden className="size-5 rtl:rotate-180" />
        {t('allReports')}
      </Link>
      <h1 className="sr-only">{t('dailyReport')}</h1>
      {DATE.test(date) ? <OneDay childId={childId} date={date} /> : <p>{t('notPublished')}</p>}
    </div>
  );
}

function OneDay({ childId, date }: { childId: string; date: string }) {
  const t = useTranslations('family');
  const locale = useLocale();
  const { data, error, refetch } = useDayReport(childId, date);
  if (data) return <ReportView report={data} />;
  if (error instanceof ApiError && error.status === 404) {
    return (
      <div>
        <p className="font-semibold">
          {formatDate(`${date}T12:00:00Z`, locale, { timeZone: 'UTC' })}
        </p>
        <p className="text-secondary">{t('notPublished')}</p>
      </div>
    );
  }
  if (error) return <ApiErrorCard error={error} onRetry={() => void refetch()} />;
  return <DaySkeleton />;
}
