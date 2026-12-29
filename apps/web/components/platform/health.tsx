'use client';

import { formatDateTime, formatNumber } from '@kf/i18n';
import { Badge, Button, Skeleton, StatusBadge, cn } from '@kf/ui';
import { CircleCheck, CircleX } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { ApiErrorCard } from '@/components/api-error-card';
import { TextLink } from '@/components/billing/parts';
import { DataTable } from '@/components/data-table';
import { recordHref } from '@/lib/surfaces';
import { useHealth } from './data';

/** Whether the platform works, and how each nursery is doing. Counts only. */
export function Health() {
  const t = useTranslations('health');
  const tenants = useTranslations('tenants');
  const locale = useLocale();
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useHealth();
  const number = (value: number) => formatNumber(value, locale);
  const state = data?.pages[0]?.data;
  // A number that asks for somebody is not told by its color alone: it is also bold.
  const alarm = (value: number) => (
    <span className={cn('tabular', value > 0 && 'font-bold text-danger-600')}>{number(value)}</span>
  );
  return (
    <div className="mt-6 flex flex-col gap-6">
      {error ? <ApiErrorCard error={error} onRetry={() => void refetch()} /> : null}
      {state ? (
        <>
          <ul
            aria-label={t('checks')}
            className="max-w-form rounded-md border border-default bg-surface shadow-1"
          >
            {state.services.map(({ name, up }) => (
              <li
                key={name}
                className="flex min-h-touch items-center justify-between gap-3 border-b border-default px-4 last:border-b-0"
              >
                {t(`services.${name}`)}
                <Badge tone={up ? 'success' : 'danger'} icon={up ? CircleCheck : CircleX}>
                  {t(up ? 'up' : 'down')}
                </Badge>
              </li>
            ))}
          </ul>
          <section aria-labelledby="queues">
            <h2 id="queues" className="mb-3 text-h2 font-semibold">
              {t('queues')}
            </h2>
            <DataTable
              caption={t('queues')}
              rows={state.queues}
              rowKey={({ name }) => name}
              columns={[
                { id: 'name', label: t('queue'), cell: ({ name }) => <bdi>{name}</bdi> },
                {
                  id: 'waiting',
                  label: t('waiting'),
                  numeric: true,
                  cell: ({ waiting }) => number(waiting),
                },
                {
                  id: 'active',
                  label: t('active'),
                  numeric: true,
                  cell: ({ active }) => number(active),
                },
                {
                  id: 'delayed',
                  label: t('delayed'),
                  numeric: true,
                  cell: ({ delayed }) => number(delayed),
                },
                { id: 'dead', label: t('dead'), numeric: true, cell: ({ dead }) => alarm(dead) },
              ]}
            />
          </section>
          <section aria-labelledby="tenant-health">
            <h2 id="tenant-health" className="mb-3 text-h2 font-semibold">
              {t('tenants')}
            </h2>
            <DataTable
              caption={t('tenants')}
              rows={data.pages.flatMap((page) => page.data.tenants)}
              rowKey={({ tenant_id }) => tenant_id}
              columns={[
                {
                  id: 'name',
                  label: tenants('name'),
                  cell: ({ tenant_id, name }) => (
                    <TextLink href={recordHref('platform', 'tenants', tenant_id)}>
                      <bdi>{name[locale]}</bdi>
                    </TextLink>
                  ),
                },
                {
                  id: 'status',
                  label: tenants('filter'),
                  cell: ({ status }) => (
                    <StatusBadge of="LifecycleStatus" value={status} locale={locale} />
                  ),
                },
                {
                  id: 'setup',
                  label: t('setup'),
                  numeric: true,
                  cell: ({ setup: { done, steps } }) =>
                    t('setupOf', { done: number(done), steps: number(steps) }),
                },
                {
                  id: 'users',
                  label: t('users'),
                  numeric: true,
                  cell: ({ active_users_7d }) => number(active_users_7d),
                },
                {
                  id: 'waiting',
                  label: t('waiting'),
                  numeric: true,
                  cell: ({ waiting }) => number(waiting),
                },
                {
                  id: 'requests',
                  label: t('requests'),
                  numeric: true,
                  cell: ({ requests_24h }) => number(requests_24h),
                },
                {
                  id: 'errors',
                  label: t('errors'),
                  numeric: true,
                  cell: ({ errors_24h }) => alarm(errors_24h),
                },
              ]}
            />
            {hasNextPage ? (
              <Button
                variant="secondary"
                className="mt-4"
                loading={isFetchingNextPage}
                onClick={() => void fetchNextPage()}
              >
                {tenants('more')}
              </Button>
            ) : null}
          </section>
          <p className="text-body-sm text-secondary">
            {t('asOf', { time: formatDateTime(state.as_of, locale) })}
          </p>
        </>
      ) : error ? null : (
        <Skeleton className="h-kiosk-photo w-full" />
      )}
    </div>
  );
}
