'use client';

import { formatNumber } from '@kf/i18n';
import { cn } from '@kf/ui';
import { CircleAlert, TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { TextLink } from '@/components/billing/parts';
import { usePercent } from '@/components/billing/data';
import { usePlaces } from '@/components/children/data';
import { Money } from '@/components/money';
import type { Alert } from './data';

/** What the lists on our pages call the filters of the API. */
const FILTERS: Readonly<Record<string, string>> = {
  branch_id: 'branch',
  overdue_bucket: 'bucket',
  bucket: 'bucket',
  cycle: 'cycle',
  status: 'status',
};

/** The page where an alert is dealt with. */
export function hrefOf({ link: { section, filter }, branch_id }: Alert): string {
  const branch = branch_id ? { branch: branch_id } : {};
  switch (section) {
    case 'incidents':
      return '/console/incidents?tab=unconfirmed';
    case 'classrooms':
      return `/console/analytics?${new URLSearchParams(branch)}#occupancy`;
    case 'aging':
      return '/console/aging';
    case 'invoices': {
      const known = Object.entries(filter).flatMap(([name, value]) => {
        const ours = FILTERS[name.replace(/^filter\[(.+)\]$/, '$1')];
        return ours ? [[ours, value]] : [];
      });
      return `/console/invoices?${new URLSearchParams({ ...branch, ...Object.fromEntries(known) })}`;
    }
  }
}

/** What needs attention now. Nothing at all when nothing does. */
export function AlertsStrip({ alerts, currency }: { alerts: readonly Alert[]; currency: string }) {
  const t = useTranslations('analytics.alerts');
  const locale = useLocale();
  const percent = usePercent();
  const { branchName } = usePlaces();
  if (alerts.length === 0) return null;
  const number = (value: number) => formatNumber(value, locale, { maximumFractionDigits: 1 });
  return (
    <section aria-labelledby="alerts">
      <h2 id="alerts" className="mb-3 text-h2 font-semibold">
        {t('title')}
      </h2>
      <ul className="flex flex-col gap-3">
        {alerts.map((alert) => {
          const { rule, severity, branch_id, value, threshold, count } = alert;
          const critical = severity === 'critical';
          const Icon = critical ? CircleAlert : TriangleAlert;
          return (
            <li
              key={`${rule}-${branch_id}`}
              className={cn(
                'flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-s-4 border-default bg-surface px-4 py-1 shadow-1',
                critical ? 'border-s-danger-600' : 'border-s-warning-600',
              )}
            >
              <Icon
                aria-hidden
                className={cn('size-5 shrink-0', critical ? 'text-danger-600' : 'text-warning-600')}
              />
              <p className="min-w-0 flex-1 basis-sidebar">
                {critical ? <span className="font-semibold">{t('critical')} </span> : null}
                {branch_id ? (
                  <>
                    <bdi className="font-medium">{branchName(branch_id)}</bdi>:{' '}
                  </>
                ) : null}
                {rule === 'collection_below_target'
                  ? t('collection', { share: percent(value ?? 0), target: percent(threshold) })
                  : rule === 'occupancy_drop'
                    ? t('occupancy', { points: number((value ?? 0) / 100) })
                    : rule === 'overdue_beyond_threshold'
                      ? t.rich('overdue', {
                          count: count ?? 0,
                          days: number(threshold),
                          amount: () => <Money value={{ amount_minor: value ?? 0, currency }} />,
                        })
                      : t('incidents', { count: count ?? 0, hours: number(threshold) })}
              </p>
              <TextLink href={hrefOf(alert)}>
                {t('open')}
                <span className="sr-only">: {t(`rules.${rule}`)}</span>
              </TextLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
