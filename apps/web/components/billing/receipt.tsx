'use client';

import { paymentReverseRequestSchema, type RequestBodyOf } from '@kf/contracts';
import { formatDateTime, formatMonth } from '@kf/i18n';
import { Badge, Button, Textarea, toast } from '@kf/ui';
import { Download, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { Facts, Loaded } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { Money } from '@/components/money';
import { useViewer } from '@/components/roles';
import { Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { authState } from '@/lib/auth/session';
import { recordHref } from '@/lib/surfaces';
import { useForm } from '@/lib/use-form';
import { useRequestKey } from '@/lib/use-request-key';
import { usePayment, useRefreshBilling, type Payment } from './data';
import { BackLink, MethodName } from './parts';

export function ReversalBadge({
  payment: { reverses, reversed_by },
}: {
  payment: Pick<Payment, 'reverses' | 'reversed_by'>;
}) {
  const t = useTranslations('billing');
  if (!reverses && !reversed_by) return null;
  return (
    <Badge tone="danger" icon={Undo2}>
      {t(reverses ? 'reversal' : 'reversed')}
    </Badge>
  );
}

/** One payment. The browser saves the sheet as a PDF or prints it, and nothing else of the page. */
export function Receipt({ id }: { id: string }) {
  const t = useTranslations('billing');
  const { surface, is } = useViewer();
  const query = usePayment(id);
  const [reversing, setReversing] = useState(false);
  return (
    <div className="flex max-w-form flex-col gap-6">
      <BackLink href={`/${surface}/payments`}>{t('backToPayments')}</BackLink>
      <Loaded query={query}>
        {(payment) => (
          <>
            <ReceiptSheet payment={payment} />
            <div className="flex flex-wrap gap-3">
              <Button icon={<Download />} onClick={() => window.print()}>
                {t('download')}
              </Button>
              {is('ACCOUNTANT') && !payment.reverses && !payment.reversed_by ? (
                <Button variant="ghost" onClick={() => setReversing(true)}>
                  {t('reverse')}
                </Button>
              ) : null}
            </div>
            <p className="text-body-sm text-secondary">{t('downloadHelp')}</p>
            {reversing ? <Reverse payment={payment} onClose={() => setReversing(false)} /> : null}
          </>
        )}
      </Loaded>
    </div>
  );
}

function ReceiptSheet({ payment }: { payment: Payment }) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const { surface } = useViewer();
  const user = useStore(authState, (state) => state.user);
  const { number, guardian, currency, amount_minor, reference, reverses, reversed_by } = payment;
  const other = reverses ?? reversed_by;
  return (
    <article
      data-print
      aria-labelledby="receipt"
      className="light flex flex-col gap-6 rounded-lg border border-default bg-surface p-6 text-primary shadow-1"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          {user?.tenant ? <p className="font-medium">{user.tenant.name[locale]}</p> : null}
          <h1 id="receipt" className="text-h1 font-semibold">
            {t('receipt')} <bdi>{number}</bdi>
          </h1>
        </div>
        <Money className="text-h1" value={{ amount_minor, currency }} />
      </header>
      <ReversalBadge payment={payment} />
      <Facts
        rows={[
          [t('payer'), <bdi key="p">{guardian.name}</bdi>],
          [t('receivedOn'), formatDateTime(payment.received_at, locale)],
          [t('method'), <MethodName key="m" method={payment.method} />],
          ...(reference ? ([[t('reference'), <bdi key="r">{reference}</bdi>]] as const) : []),
          ...(payment.recorded_by
            ? ([[t('recordedBy'), <bdi key="b">{payment.recorded_by.display_name}</bdi>]] as const)
            : []),
          ...(other
            ? ([
                [
                  t(reverses ? 'reversesPayment' : 'reversedBy'),
                  <Link
                    key="o"
                    href={recordHref(surface, 'payments', other.id)}
                    className="focus-ring rounded-sm text-primary-600 underline underline-offset-4"
                  >
                    <bdi>{other.number}</bdi>
                  </Link>,
                ],
              ] as const)
            : []),
          ...(payment.reason ? ([[t('reason'), payment.reason]] as const) : []),
        ]}
      />
      <Allocations
        currency={currency}
        credit={payment.unallocated_minor}
        rows={payment.allocations.map((row) => ({
          id: row.invoice_id,
          number: (
            <Link
              href={recordHref(surface, 'invoices', row.invoice_id)}
              className="focus-ring rounded-sm text-primary-600 underline underline-offset-4"
            >
              <bdi>{row.invoice_number}</bdi>
            </Link>
          ),
          child: row.child.name[locale],
          cycle: row.cycle,
          amount_minor: row.amount_minor,
        }))}
      />
    </article>
  );
}

/** What a payment covers, on the receipt and in the preview of one. */
export function Allocations({
  rows,
  credit,
  currency,
}: {
  rows: readonly {
    readonly id: string;
    readonly number: ReactNode;
    readonly child: string;
    readonly cycle: string;
    readonly amount_minor: number;
  }[];
  credit: number;
  currency: string;
}) {
  const t = useTranslations('billing');
  const locale = useLocale();
  if (rows.length === 0 && credit === 0) return null;
  const line = 'flex items-baseline justify-between gap-4 py-3';
  return (
    <section>
      <h2 className="font-semibold">{t('covers')}</h2>
      <ul className="divide-y divide-default border-b border-default">
        {rows.map(({ id, number, child, cycle, amount_minor }) => (
          <li key={id} className={line}>
            <span>
              {number}
              <span className="block text-body-sm text-secondary">
                <bdi>{child}</bdi> · {formatMonth(cycle, locale)}
              </span>
            </span>
            <Money value={{ amount_minor, currency }} />
          </li>
        ))}
        {credit > 0 ? (
          <li className={line}>
            <span>{t('keptAsCredit')}</span>
            <Money value={{ amount_minor: credit, currency }} />
          </li>
        ) : null}
      </ul>
    </section>
  );
}

function Reverse({ payment: { id }, onClose }: { payment: Payment; onClose: () => void }) {
  const t = useTranslations();
  const api = useApi();
  const refresh = useRefreshBilling();
  const { key, onInput } = useRequestKey();
  const form = useForm({
    schema: paymentReverseRequestSchema,
    send: (body: RequestBodyOf<'/payments/{id}/reverse', 'post'>) =>
      api.request('post', '/payments/{id}/reverse', {
        params: { id },
        body,
        idempotencyKey: key.current,
      }),
    onDone: () => {
      void refresh();
      toast.success(t('billing.reversedDone'));
      onClose();
    },
  });
  return (
    <Sheet title={t('billing.reverseTitle')} onClose={onClose}>
      <form {...form.handlers} onInput={onInput} noValidate className="flex flex-col gap-4">
        <p className="rounded-md bg-warning-100 p-3">{t('billing.reverseBody')}</p>
        <Failure error={form.failure} />
        <Textarea
          label={t('billing.reason')}
          name="/reason"
          dir="auto"
          rows={3}
          maxLength={500}
          requiredText={t('common.required')}
          error={form.messageFor('/reason')}
        />
        <Button
          type="submit"
          variant="destructive"
          loading={form.pending}
          className="min-h-touch-lg"
        >
          {t('billing.reverse')}
        </Button>
      </form>
    </Sheet>
  );
}
