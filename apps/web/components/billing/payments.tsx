'use client';

import { formatDate } from '@kf/i18n';
import { Button, Input, Select, Skeleton, buttonVariants } from '@kf/ui';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { ApiErrorCard } from '@/components/api-error-card';
import { DataTable } from '@/components/data-table';
import { Money } from '@/components/money';
import { useViewer } from '@/components/roles';
import { recordHref } from '@/lib/surfaces';
import { useAddressFilters, usePayments } from './data';
import { MethodName, MethodOptions } from './parts';
import { ReversalBadge } from './receipt';

/** Every payment and every reversal, newest first. */
export function Payments() {
  const t = useTranslations();
  const locale = useLocale();
  const { surface, can } = useViewer();
  const { values, change } = useAddressFilters(['method', 'from', 'to']);
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } =
    usePayments(values);
  const rows = data?.pages.flatMap((page) => page.data);
  const filtered = Object.values(values).some(Boolean);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1 font-semibold">{t('sections.payments')}</h1>
        {can('payment:create') ? (
          <Link href="/console/record-payment" className={buttonVariants()}>
            {t('sections.record-payment')}
          </Link>
        ) : null}
      </div>
      <search className="my-6 grid gap-4 sm:grid-cols-3">
        <Select
          label={t('billing.method')}
          value={values.method}
          onChange={({ target }) => change({ method: target.value })}
        >
          <option value="">{t('billing.any')}</option>
          <MethodOptions />
        </Select>
        <Input
          type="date"
          label={t('billing.fromDay')}
          value={values.from}
          onChange={({ target }) => change({ from: target.value })}
        />
        <Input
          type="date"
          label={t('billing.toDay')}
          value={values.to}
          onChange={({ target }) => change({ to: target.value })}
        />
      </search>
      {error ? (
        <div className="mb-4">
          <ApiErrorCard error={error} onRetry={() => void refetch()} />
        </div>
      ) : null}
      {rows ? (
        rows.length === 0 ? (
          <p className="text-secondary">
            {t(filtered ? 'billing.noneFoundPayments' : 'billing.noPayments')}
          </p>
        ) : (
          <DataTable
            caption={t('sections.payments')}
            rows={rows}
            rowKey={({ id }) => id}
            columns={[
              {
                id: 'number',
                label: t('billing.receipt'),
                cell: ({ id, number }) => (
                  <Link
                    href={recordHref(surface, 'payments', id)}
                    className="focus-ring rounded-sm text-primary-600 underline underline-offset-4"
                  >
                    <bdi>{number}</bdi>
                  </Link>
                ),
              },
              {
                id: 'guardian',
                label: t('billing.payer'),
                cell: ({ guardian }) => <bdi>{guardian.name}</bdi>,
              },
              {
                id: 'day',
                label: t('billing.receivedOn'),
                cell: ({ received_at }) => formatDate(received_at, locale),
              },
              {
                id: 'method',
                label: t('billing.method'),
                cell: (payment) => (
                  <span className="flex flex-wrap items-center gap-2">
                    <MethodName method={payment.method} />
                    <ReversalBadge payment={payment} />
                  </span>
                ),
              },
              {
                id: 'amount',
                label: t('billing.amount'),
                numeric: true,
                cell: ({ amount_minor, currency }) => <Money value={{ amount_minor, currency }} />,
              },
            ]}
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
