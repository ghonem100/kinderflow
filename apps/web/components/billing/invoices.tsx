'use client';

import { INVOICE_FLAG, OVERDUE_BUCKET } from '@kf/contracts';
import { formatDay, formatMonth } from '@kf/i18n';
import { Button, Input, Select, Skeleton } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { ApiErrorCard } from '@/components/api-error-card';
import { DataTable, type Column } from '@/components/data-table';
import { Money } from '@/components/money';
import { useViewer } from '@/components/roles';
import { recordHref } from '@/lib/surfaces';
import { useSearch } from '@/lib/use-search';
import {
  isFull,
  useAddressFilters,
  useInvoices,
  type InvoiceFilters,
  type InvoiceSummary,
} from './data';
import { BranchFilter, InvoiceBadge, InvoiceFlags, InvoiceStatusOptions } from './parts';

/** Two filters in one control: both say what to look at in a draft. */
const WAITING = 'discount';

/** The nursery's invoices, by state, cycle and age (KF-S6-FE-001). */
export function Invoices() {
  const t = useTranslations();
  const { typed, setTyped, search, tooShort, clear: clearSearch } = useSearch();
  const { values, change } = useAddressFilters(['status', 'cycle', 'branch', 'bucket', 'check']);
  const { status, cycle, branch, bucket, check } = values;
  const filtered = search !== '' || Object.values(values).some(Boolean);
  return (
    <>
      <h1 className="text-h1 font-semibold">{t('sections.invoices')}</h1>
      <search className="my-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Input
          type="search"
          label={t('billing.search')}
          helper={tooShort ? t('children.searchHelp') : undefined}
          dir="auto"
          maxLength={100}
          value={typed}
          onChange={({ target }) => setTyped(target.value)}
        />
        <Select
          label={t('fields.status')}
          value={status}
          onChange={({ target }) => change({ status: target.value })}
        >
          <option value="">{t('billing.any')}</option>
          <InvoiceStatusOptions />
        </Select>
        <Input
          type="month"
          label={t('billing.cycle')}
          value={cycle}
          onChange={({ target }) => change({ cycle: target.value })}
        />
        <Select
          label={t('billing.age')}
          value={bucket}
          onChange={({ target }) => change({ bucket: target.value })}
        >
          <option value="">{t('billing.any')}</option>
          {OVERDUE_BUCKET.map((value) => (
            <option key={value} value={value}>
              {t(`billing.buckets.${value}`)}
            </option>
          ))}
        </Select>
        <Select
          label={t('billing.check')}
          value={check}
          onChange={({ target }) => change({ check: target.value })}
        >
          <option value="">{t('billing.any')}</option>
          <option value={WAITING}>{t('billing.flags.needs_discount_approval')}</option>
          {INVOICE_FLAG.map((value) => (
            <option key={value} value={value}>
              {t(`billing.flags.${value}`)}
            </option>
          ))}
        </Select>
        <BranchFilter value={branch} onChange={(next) => change({ branch: next })} />
      </search>
      <InvoiceTable
        filters={{
          status,
          cycle,
          branch,
          bucket,
          search,
          flag: check === WAITING ? undefined : check,
          waiting: check === WAITING,
        }}
        empty={t(filtered ? 'billing.noneFound' : 'billing.noInvoices')}
      />
      {filtered ? (
        <Button
          variant="ghost"
          className="mt-4"
          onClick={() => {
            clearSearch();
            change({ status: '', cycle: '', branch: '', bucket: '', check: '' });
          }}
        >
          {t('billing.clear')}
        </Button>
      ) : null}
    </>
  );
}

export function InvoiceTable({ filters, empty }: { filters: InvoiceFilters; empty: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const { surface } = useViewer();
  const query = useInvoices(filters);
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  const rows = data?.pages.flatMap((page) => page.data).filter(isFull);
  const columns: readonly Column<InvoiceSummary>[] = [
    {
      id: 'number',
      label: t('billing.invoice'),
      cell: ({ id, number, kind }) => (
        <span className="flex flex-col items-start">
          <Link
            href={recordHref(surface, 'invoices', id)}
            className="focus-ring rounded-sm text-primary-600 underline underline-offset-4"
          >
            <bdi>{number ?? t('billing.draft')}</bdi>
          </Link>
          {kind === 'PENALTY' ? (
            <span className="text-body-sm font-regular text-secondary">{t('billing.lateFee')}</span>
          ) : null}
        </span>
      ),
    },
    {
      id: 'child',
      label: t('billing.child'),
      cell: ({ child }) => <bdi>{child.name[locale]}</bdi>,
    },
    {
      id: 'cycle',
      label: t('billing.cycle'),
      cell: ({ cycle }) => formatMonth(cycle, locale),
    },
    {
      id: 'due',
      label: t('billing.due'),
      cell: ({ due_date, overdue_days }) => (
        <span className="flex flex-col items-end md:items-start">
          {due_date ? formatDay(due_date, locale) : '—'}
          {overdue_days ? (
            <span className="text-body-sm text-danger-600">
              {t('billing.lateDays', { days: overdue_days })}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: 'status',
      label: t('fields.status'),
      cell: (invoice) => (
        <span className="flex flex-wrap items-center gap-2">
          <InvoiceBadge status={invoice.status} />
          <InvoiceFlags invoice={invoice} />
        </span>
      ),
    },
    {
      id: 'total',
      label: t('billing.total'),
      numeric: true,
      cell: ({ total_minor: amount_minor, currency }) => (
        <Money value={{ amount_minor, currency }} />
      ),
    },
    {
      id: 'balance',
      label: t('billing.balance'),
      numeric: true,
      // A draft is not owed by anyone yet.
      cell: ({ status, balance_minor: amount_minor, currency }) =>
        status === 'DRAFT' ? '—' : <Money value={{ amount_minor, currency }} />,
    },
  ];
  return (
    <>
      {error ? (
        <div className="mb-4">
          <ApiErrorCard error={error} onRetry={() => void refetch()} />
        </div>
      ) : null}
      {rows ? (
        rows.length === 0 ? (
          <p className="text-secondary">{empty}</p>
        ) : (
          <DataTable
            caption={t('sections.invoices')}
            columns={columns}
            rows={rows}
            rowKey={({ id }) => id}
          />
        )
      ) : error ? null : (
        <Skeleton className="h-kiosk-action w-full" />
      )}
      {hasNextPage ? (
        <Button
          variant="secondary"
          className="mt-4"
          loading={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {t('common.more')}
        </Button>
      ) : null}
    </>
  );
}
