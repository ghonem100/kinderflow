'use client';

import { formatDay } from '@kf/i18n';
import { Skeleton } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import { ApiErrorCard } from '@/components/api-error-card';
import { DataTable } from '@/components/data-table';
import { Money } from '@/components/money';
import { useViewer } from '@/components/roles';
import { ChildPlan } from './assignments';
import { useInvoices, type InvoiceStatusView } from './data';
import { InvoiceTable } from './invoices';
import { InvoiceBadge, Panel } from './parts';

/** The fees in a child's record: the plan, and the invoices as far as the role may read them. */
export function ChildFees({ childId, name }: { childId: string; name: string }) {
  const t = useTranslations('billing');
  const { is } = useViewer();
  return (
    <div className="flex flex-col gap-6">
      <Panel title={t('plan')}>
        <ChildPlan childId={childId} name={name} />
      </Panel>
      <section aria-labelledby="child-invoices">
        <h2 id="child-invoices" className="mb-3 text-h3 font-semibold">
          {t('invoices')}
        </h2>
        {is('OWNER') || is('BRANCH_MANAGER') || is('ACCOUNTANT') ? (
          <InvoiceTable filters={{ child: childId }} empty={t('noInvoicesChild')} />
        ) : (
          <StatusOnly childId={childId} />
        )}
      </section>
    </div>
  );
}

/** What a receptionist may say to "do I owe anything?" (FL-03): no lines, no discounts. */
function StatusOnly({ childId }: { childId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const { data, error, refetch } = useInvoices({ child: childId });
  const rows = data?.pages
    .flatMap((page) => page.data)
    .filter((row): row is InvoiceStatusView => row.view === 'status');
  if (error) return <ApiErrorCard error={error} onRetry={() => void refetch()} />;
  if (!rows) return <Skeleton className="h-kiosk-action w-full" />;
  if (rows.length === 0) {
    return <p className="text-secondary">{t('billing.noInvoicesChild')}</p>;
  }
  return (
    <DataTable
      caption={t('billing.invoices')}
      rows={rows}
      rowKey={({ id }) => id}
      columns={[
        {
          id: 'number',
          label: t('billing.invoice'),
          cell: ({ number }) => <bdi>{number}</bdi>,
        },
        {
          id: 'status',
          label: t('fields.status'),
          cell: ({ status }) => <InvoiceBadge status={status} />,
        },
        {
          id: 'due',
          label: t('billing.due'),
          cell: ({ due_date }) => formatDay(due_date, locale),
        },
        {
          id: 'balance',
          label: t('billing.balance'),
          numeric: true,
          cell: ({ balance_minor: amount_minor, currency }) => (
            <Money value={{ amount_minor, currency }} />
          ),
        },
      ]}
    />
  );
}
