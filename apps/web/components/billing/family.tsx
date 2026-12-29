'use client';

import { formatDate, formatDay, formatMonth } from '@kf/i18n';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Card, Loaded } from '@/components/children/section';
import { Money } from '@/components/money';
import { PagedList } from '@/components/paged-list';
import { recordHref } from '@/lib/surfaces';
import { moneyOf, useInvoices, useMyBalance, usePayments, type GuardianBalance } from './data';
import { InvoiceBadge, Panel } from './parts';
import { ReversalBadge } from './receipt';

/** What a parent owes, for what, and how to pay it (KF-S6-FE-004). There is no payment in the app. */
export function FamilyPayments() {
  const t = useTranslations();
  const balance = useMyBalance();
  return (
    <div className="mx-auto flex w-full max-w-form flex-col gap-8">
      <h1 className="text-h1 font-semibold">{t('sections.payments')}</h1>
      <Loaded query={balance}>
        {(data) => (
          <>
            <BalanceCard balance={data} />
            <Instructions balance={data} />
          </>
        )}
      </Loaded>
      <InvoiceCards />
      <ReceiptCards />
    </div>
  );
}

function BalanceCard({ balance }: { balance: GuardianBalance }) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const { currency, owed_minor, overdue_minor, credit_minor, balance_minor } = balance;
  const amount = (amount_minor: number) => () => <Money value={{ amount_minor, currency }} />;
  // Credit is not a debt below zero. It is said in words.
  const due = moneyOf(balance_minor, currency).atLeast(moneyOf(0, currency));
  return (
    <Panel title={t('youOwe')}>
      <p>
        <Money className="text-display" value={due.toJSON()} />
      </p>
      {owed_minor === 0 ? <p>{t('nothingOwed')}</p> : null}
      {overdue_minor > 0 ? (
        <p className="rounded-md bg-danger-100 p-3 font-medium">
          {t.rich('ofThatOverdue', { amount: amount(overdue_minor) })}
        </p>
      ) : balance.next_due_date ? (
        <p>{t('payBefore', { day: formatDay(balance.next_due_date, locale) })}</p>
      ) : null}
      {credit_minor > 0 ? (
        <p className="rounded-md bg-primary-100 p-3">
          {t.rich(owed_minor > 0 ? 'creditCounted' : 'youHaveCredit', {
            amount: amount(credit_minor),
          })}
        </p>
      ) : null}
    </Panel>
  );
}

function Instructions({ balance }: { balance: GuardianBalance }) {
  const t = useTranslations('billing');
  const locale = useLocale();
  if (balance.owed_minor === 0 && !balance.payment_instructions) return null;
  return (
    <Panel title={t('howToPay')}>
      <p className="whitespace-pre-line select-text">
        {balance.payment_instructions?.[locale] ?? t('askNursery')}
      </p>
    </Panel>
  );
}

const Section = ({ id, title, children }: { id: string; title: string; children: ReactNode }) => (
  <section aria-labelledby={id}>
    <h2 id={id} className="mb-3 text-h2 font-semibold">
      {title}
    </h2>
    {children}
  </section>
);

/** The whole card opens the record. */
const cardLink = 'focus-ring rounded-sm font-semibold after:absolute after:inset-0';

function InvoiceCards() {
  const t = useTranslations('billing');
  const locale = useLocale();
  const query = useInvoices({});
  return (
    <Section id="invoices" title={t('invoices')}>
      <PagedList query={query} empty={t('noInvoicesFamily')}>
        {(invoice) =>
          invoice.view === 'status' ? null : (
            <Card key={invoice.id}>
              <div className="relative flex items-start justify-between gap-4">
                <div className="flex min-w-0 flex-col items-start gap-1">
                  <Link href={recordHref('parent', 'invoices', invoice.id)} className={cardLink}>
                    <bdi>{invoice.child.name[locale]}</bdi> · {formatMonth(invoice.cycle, locale)}
                  </Link>
                  <span className="text-body-sm text-secondary">
                    <bdi>{invoice.number}</bdi>
                    {invoice.kind === 'PENALTY' ? ` · ${t('lateFee')}` : ''}
                  </span>
                  <InvoiceBadge status={invoice.status} />
                </div>
                <div className="shrink-0 text-end">
                  <Money
                    value={{ amount_minor: invoice.total_minor, currency: invoice.currency }}
                  />
                  {invoice.balance_minor > 0 && invoice.due_date ? (
                    <span className="block text-body-sm text-secondary">
                      {t('dueOn', { day: formatDay(invoice.due_date, locale) })}
                    </span>
                  ) : null}
                </div>
              </div>
            </Card>
          )
        }
      </PagedList>
    </Section>
  );
}

function ReceiptCards() {
  const t = useTranslations('billing');
  const locale = useLocale();
  const query = usePayments();
  return (
    <Section id="receipts" title={t('receipts')}>
      <PagedList query={query} empty={t('noReceipts')}>
        {(payment) => (
          <Card key={payment.id}>
            <div className="relative flex items-start justify-between gap-4">
              <div className="flex flex-col items-start gap-1">
                <Link href={recordHref('parent', 'payments', payment.id)} className={cardLink}>
                  <bdi>{payment.number}</bdi>
                </Link>
                <span className="text-body-sm text-secondary">
                  {formatDate(payment.received_at, locale)}
                </span>
                <ReversalBadge payment={payment} />
              </div>
              <Money value={{ amount_minor: payment.amount_minor, currency: payment.currency }} />
            </div>
          </Card>
        )}
      </PagedList>
    </Section>
  );
}
