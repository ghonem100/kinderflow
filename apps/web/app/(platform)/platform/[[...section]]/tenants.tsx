'use client';

import { LIFECYCLE_STATUS, type components } from '@kf/contracts';
import { formatDate } from '@kf/i18n';
import { Button, STATUS, Skeleton, StatusBadge } from '@kf/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useId, useRef, useState } from 'react';
import { ApiErrorCard } from '@/components/api-error-card';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';
import { recordHref } from '@/lib/surfaces';
import { NewTenantSheet } from './new-tenant-sheet';

type Tenant = components['schemas']['PlatformTenant'];

/** The registry of nurseries, and the way to add one (KF-S1-FE-PLT-001). */
export function Tenants() {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const filterId = useId();
  const sheet = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState('');
  const {
    data,
    error,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useInfiniteQuery({
    queryKey: queryKey('platform', 'tenants', { status }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/platform/tenants', {
        signal,
        query: { 'filter[status]': status || null, cursor: pageParam },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
  });
  const tenants = data?.pages.flatMap((page) => page.data);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1 font-semibold">{t('sections.tenants')}</h1>
        <Button icon={<Plus />} onClick={() => sheet.current?.showModal()}>
          {t('tenants.add')}
        </Button>
      </div>
      <NewTenantSheet ref={sheet} />

      <div className="mt-6 flex items-center gap-3">
        <label htmlFor={filterId} className="text-body-sm font-medium text-secondary">
          {t('tenants.filter')}
        </label>
        <select
          id={filterId}
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          className="focus-ring min-h-touch rounded-md border border-strong bg-surface px-3"
        >
          <option value="">{t('tenants.all')}</option>
          {LIFECYCLE_STATUS.map((value) => (
            <option key={value} value={value}>
              {STATUS.LifecycleStatus[value][locale]}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-4">
        {error && !tenants ? (
          <ApiErrorCard error={error} onRetry={() => void refetch()} />
        ) : !tenants ? (
          <Skeleton className="h-kiosk-action w-full" />
        ) : tenants.length === 0 ? (
          <p className="text-secondary">{t(status ? 'tenants.emptyFilter' : 'tenants.empty')}</p>
        ) : (
          <TenantTable tenants={tenants} />
        )}
      </div>
      {isFetchNextPageError ? (
        <div className="mt-4">
          <ApiErrorCard error={error} onRetry={() => void fetchNextPage()} />
        </div>
      ) : hasNextPage ? (
        <Button
          variant="secondary"
          className="mt-4"
          loading={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {t('tenants.more')}
        </Button>
      ) : null}
    </>
  );
}

/** A table that becomes a list of cards on a phone (Design §14). */
function TenantTable({ tenants }: { tenants: readonly Tenant[] }) {
  const t = useTranslations('tenants');
  const locale = useLocale();
  const cell = 'block py-1 md:table-cell md:px-4 md:py-3';
  return (
    // The roles stay when CSS turns the table into blocks, which would drop them.
    <table
      role="table"
      className="block w-full rounded-md bg-surface shadow-1 md:table md:border-collapse"
    >
      <thead role="rowgroup" className="sr-only md:not-sr-only md:table-header-group">
        <tr role="row" className="border-b border-default text-start text-body-sm text-secondary">
          {(['name', 'slug', 'filter', 'contact', 'created'] as const).map((column) => (
            <th
              key={column}
              role="columnheader"
              scope="col"
              className="px-4 py-3 text-start font-medium"
            >
              {t(column)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup" className="block md:table-row-group">
        {tenants.map((tenant) => (
          <tr
            key={tenant.id}
            role="row"
            className="block border-b border-default p-4 last:border-b-0 md:table-row md:p-0"
          >
            <td role="cell" className={`${cell} font-medium`}>
              <Link
                href={recordHref('platform', 'tenants', tenant.id)}
                className="focus-ring inline-flex min-h-touch items-center rounded-sm text-primary-600 underline-offset-4 hover:underline"
              >
                <bdi>{tenant.name[locale]}</bdi>
              </Link>
            </td>
            <td role="cell" className={cell}>
              <bdi>{tenant.slug}</bdi>
            </td>
            <td role="cell" className={cell}>
              <StatusBadge of="LifecycleStatus" value={tenant.status} locale={locale} />
            </td>
            <td role="cell" className={`${cell} break-all`}>
              <bdi>{tenant.contact_email ?? '—'}</bdi>
            </td>
            <td role="cell" className={`${cell} text-secondary`}>
              {formatDate(tenant.created_at, locale)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
