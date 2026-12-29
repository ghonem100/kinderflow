'use client';

import { formatDate } from '@kf/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { dayIn } from '@/lib/attendance/view';

const DAY_MS = 86_400_000;

/** "Today", "Yesterday", or the date, on the calendar of the nursery. */
export function useDayTitle(): (date: string, timeZone: string) => string {
  const t = useTranslations('family');
  const locale = useLocale();
  return (date, timeZone) => {
    const now = Date.now();
    if (date === dayIn(timeZone, now)) return t('today');
    if (date === dayIn(timeZone, now - DAY_MS)) return t('yesterday');
    return formatDate(`${date}T12:00:00Z`, locale, { timeZone: 'UTC' });
  };
}

/** Where the report of one day is. The day is not a record, so it stands in the query. */
export const reportHref = (childId: string, date: string): string =>
  `/parent/reports/${childId}?date=${date}`;
