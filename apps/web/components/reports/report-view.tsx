'use client';

import { formatDate } from '@kf/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { Timeline } from '@/components/activity/timeline';
import { shownIn } from './content';
import type { PublishedReport } from './data';
import { Gallery } from './gallery';

/**
 * A report as the family sees it. The teacher's preview and the parent's page both
 * render this and nothing else, so that what was approved is what is read (BR-13).
 */
export function ReportView({ report }: { report: PublishedReport }) {
  const t = useTranslations('reports');
  const locale = useLocale();
  const { language, text } = shownIn(report.content, locale);
  return (
    <article data-testid="report" className="flex flex-col gap-6">
      <header>
        <h2 className="text-h2 font-semibold">{t('dayOf', { name: report.child.name[locale] })}</h2>
        <p className="text-secondary">
          {/* A calendar day has no zone: noon in UTC is that day everywhere it matters. */}
          {formatDate(`${report.date}T12:00:00Z`, locale, { timeZone: 'UTC' })}
        </p>
      </header>
      <p lang={language} dir={language === 'ar' ? 'rtl' : 'ltr'} className="whitespace-pre-line">
        {text}
      </p>
      <Gallery photos={report.media} label={t('photos')} />
      {report.activities.length > 0 ? (
        <section>
          <h3 className="mb-3 text-h3 font-semibold">{t('activities')}</h3>
          <Timeline activities={report.activities} timeZone={report.timezone} />
        </section>
      ) : null}
      {report.teacher_name ? (
        <p className="text-body-sm text-secondary">{t('signed', { name: report.teacher_name })}</p>
      ) : null}
    </article>
  );
}
