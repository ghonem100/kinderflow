'use client';

import { formatDay, formatNumber } from '@kf/i18n';
import { buttonVariants } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Facts, Loaded } from '@/components/children/section';
import { Money } from '@/components/money';
import { useViewer } from '@/components/roles';
import { CreditNoteList } from './credit-notes';
import { useAging, useInvoices } from './data';
import { InvoiceTable } from './invoices';
import { BranchFilter, Panel, TextLink } from './parts';

/** Where the nursery's money stands, and what waits for this person (KF-S6-FE-001). */
export function BillingHome() {
  const t = useTranslations();
  const { can } = useViewer();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1 font-semibold">{t('sections.billing')}</h1>
        <div className="flex flex-wrap gap-3 empty:hidden">
          {can('payment:create') ? (
            <Link href="/console/record-payment" className={buttonVariants()}>
              {t('sections.record-payment')}
            </Link>
          ) : null}
          {can('invoice:create') ? (
            <Link href="/console/cycle" className={buttonVariants({ variant: 'secondary' })}>
              {t('sections.cycle')}
            </Link>
          ) : null}
        </div>
      </div>
      {/* The accountant has these in the navigation. An owner comes by here. */}
      <nav aria-label={t('sections.billing')} className="flex flex-wrap gap-x-6">
        {(['invoices', 'payments', 'fee-plans', 'credit-notes', 'aging'] as const).map(
          (section) => (
            <TextLink key={section} href={`/console/${section}`}>
              {t(`sections.${section}`)}
            </TextLink>
          ),
        )}
      </nav>
      <AgingPanel />
      <WaitingDiscounts />
      <WaitingCredits />
    </div>
  );
}

/** Each age leads to its invoices. */
export function AgingPanel() {
  const t = useTranslations('billing');
  const locale = useLocale();
  const [branch, setBranch] = useState('');
  const aging = useAging(branch);
  return (
    <Panel title={t('receivables')}>
      <div className="grid empty:hidden sm:grid-cols-2">
        <BranchFilter value={branch} onChange={setBranch} />
      </div>
      <Loaded query={aging}>
        {({ as_of, currency, buckets, total_minor, overdue_minor }) => (
          <>
            <Facts
              rows={[
                [
                  t('openTotal'),
                  <Money
                    key="t"
                    className="text-h2"
                    value={{ amount_minor: total_minor, currency }}
                  />,
                ],
                [
                  t('overdueTotal'),
                  <Money
                    key="o"
                    className="text-h2"
                    value={{ amount_minor: overdue_minor, currency }}
                  />,
                ],
              ]}
            />
            <table className="w-full">
              <caption className="sr-only">{t('receivables')}</caption>
              <thead>
                <tr className="border-b border-default text-body-sm text-secondary">
                  <Head>{t('age')}</Head>
                  <Head end>{t('invoices')}</Head>
                  <Head end>{t('balance')}</Head>
                </tr>
              </thead>
              <tbody>
                {buckets.map(({ bucket, invoices, balance_minor: amount_minor }) => (
                  <tr key={bucket} className="border-b border-default last:border-b-0">
                    <th scope="row" className="text-start font-regular">
                      {invoices > 0 ? (
                        <TextLink
                          href={`/console/invoices?${new URLSearchParams({
                            bucket,
                            ...(branch ? { branch } : {}),
                          })}`}
                        >
                          {t(`buckets.${bucket}`)}
                        </TextLink>
                      ) : (
                        <span className="flex min-h-touch items-center">
                          {t(`buckets.${bucket}`)}
                        </span>
                      )}
                    </th>
                    <td className="tabular text-end">{formatNumber(invoices, locale)}</td>
                    <td className="text-end">
                      <Money value={{ amount_minor, currency }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-body-sm text-secondary">
              {t('asOf', { day: formatDay(as_of, locale) })}
            </p>
          </>
        )}
      </Loaded>
    </Panel>
  );
}

const Head = ({ end = false, children }: { end?: boolean; children: ReactNode }) => (
  <th scope="col" className={`py-2 font-medium ${end ? 'text-end' : 'text-start'}`}>
    {children}
  </th>
);

export function Aging() {
  const t = useTranslations('sections');
  return (
    <>
      <h1 className="mb-6 text-h1 font-semibold">{t('aging')}</h1>
      <AgingPanel />
    </>
  );
}

/** Drafts with a manual discount: the owner approves them, and the accountant sees them wait. */
function WaitingDiscounts() {
  const t = useTranslations('billing');
  const filters = { waiting: true };
  const query = useInvoices(filters);
  if (!query.data?.pages.some((page) => page.data.length > 0)) return null;
  return (
    <section aria-labelledby="waiting-discounts">
      <h2 id="waiting-discounts" className="mb-3 text-h2 font-semibold">
        {t('waitingDiscounts')}
      </h2>
      <InvoiceTable filters={filters} empty={t('noneFound')} />
    </section>
  );
}

function WaitingCredits() {
  const t = useTranslations('billing');
  return <CreditNoteList status="PENDING" title={t('waitingCredits')} />;
}
