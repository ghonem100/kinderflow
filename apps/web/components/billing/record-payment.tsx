'use client';

import { paymentCreateRequestSchema, type RequestBodyOf } from '@kf/contracts';
import { DEFAULT_TIME_ZONE, amountText, formatDateTime, formatDay, formatMonth } from '@kf/i18n';
import { Money as Amount, settleInOrder, type Currency } from '@kf/shared';
import { Button, Input, Select, toast } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { AmountInput } from '@/components/amount-input';
import { GuardianSearch, type PickedGuardian } from '@/components/children/guardian-picker';
import { Facts, Loaded } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { Money } from '@/components/money';
import { useViewer } from '@/components/roles';
import { Confirm, Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { fromLocalInput, toLocalInput } from '@/lib/attendance/view';
import { amountIn } from '@/lib/forms';
import { recordHref } from '@/lib/surfaces';
import { useForm } from '@/lib/use-form';
import {
  moneyOf,
  useGuardianBalance,
  useRefreshBilling,
  useRefusal,
  type GuardianBalance,
  type Payment,
} from './data';
import { InvoiceBadge, MethodName, MethodOptions, Panel } from './parts';
import { Allocations } from './receipt';

type Body = RequestBodyOf<'/payments', 'post'>;
/** The API takes this many invoices in one payment. */
const MAX_ALLOCATIONS = 50;

/** Who pays, what they owe, how the money is split, the receipt, and only then the payment (Design §07). */
export function RecordPayment() {
  const t = useTranslations();
  const [guardian, setGuardian] = useState<PickedGuardian | null>(null);
  const name = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // The result that was pressed is gone.
    if (guardian) name.current?.focus();
  }, [guardian]);
  return (
    <div className="flex max-w-form flex-col gap-6">
      <h1 className="text-h1 font-semibold">{t('sections.record-payment')}</h1>
      {guardian ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-primary-100 p-4">
            <h2 ref={name} tabIndex={-1} className="text-h3 font-semibold outline-none">
              <bdi>{guardian.name}</bdi>
            </h2>
            <Button variant="ghost" onClick={() => setGuardian(null)}>
              {t('guardians.someoneElse')}
            </Button>
          </div>
          <Owed key={guardian.id} id={guardian.id} />
        </>
      ) : (
        <GuardianSearch
          helper={t('billing.payerHelp')}
          none={t('billing.payerNotFound')}
          onPick={setGuardian}
        />
      )}
    </div>
  );
}

function Owed({ id }: { id: string }) {
  const t = useTranslations('billing');
  const query = useGuardianBalance(id);
  return (
    <Loaded query={query}>
      {(balance) => (
        <>
          <Panel title={t('receivables')}>
            <BalanceFacts balance={balance} />
            {balance.credit_minor > 0 && balance.open_invoices.length > 0 ? (
              <UseCredit balance={balance} />
            ) : null}
          </Panel>
          {balance.open_invoices.length === 0 ? (
            <p role="status">{t('refused.no_open_invoice')}</p>
          ) : (
            <PaymentForm balance={balance} />
          )}
        </>
      )}
    </Loaded>
  );
}

export function BalanceFacts({ balance }: { balance: GuardianBalance }) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const { currency, owed_minor, overdue_minor, credit_minor, next_due_date } = balance;
  const amount = (amount_minor: number) => <Money value={{ amount_minor, currency }} />;
  return (
    <Facts
      rows={[
        [t('openTotal'), amount(owed_minor)],
        ...(overdue_minor > 0 ? ([[t('overdueTotal'), amount(overdue_minor)]] as const) : []),
        ...(credit_minor > 0 ? ([[t('credit'), amount(credit_minor)]] as const) : []),
        ...(next_due_date ? ([[t('nextDue'), formatDay(next_due_date, locale)]] as const) : []),
      ]}
    />
  );
}

/** Credit from an earlier payment pays the oldest invoices. */
function UseCredit({ balance }: { balance: GuardianBalance }) {
  const t = useTranslations('billing');
  const api = useApi();
  const refresh = useRefreshBilling();
  const refusal = useRefusal();
  const key = useRef('');
  const [asking, setAsking] = useState(false);
  const { credit_minor, owed_minor, currency, guardian } = balance;
  const used = moneyOf(credit_minor, currency).atMost(moneyOf(owed_minor, currency));
  const apply = useMutation({
    mutationFn: () => {
      key.current ||= crypto.randomUUID();
      return api.request('post', '/guardians/{id}/apply-credit', {
        params: { id: guardian.id },
        body: {},
        idempotencyKey: key.current,
      });
    },
    onSuccess: () => {
      key.current = '';
      toast.success(t('creditUsed'));
      setAsking(false);
      void refresh();
    },
  });
  return (
    <>
      <Button variant="secondary" className="self-start" onClick={() => setAsking(true)}>
        {t('useCredit')}
      </Button>
      {asking ? (
        <Confirm
          destructive={false}
          title={t('useCreditTitle')}
          body={t.rich('useCreditBody', { amount: () => <Money value={used.toJSON()} /> })}
          action={t('useCredit')}
          pending={apply.isPending}
          failure={<Failure error={apply.error} message={refusal(apply.error)} />}
          onConfirm={() => apply.mutate()}
          onClose={() => setAsking(false)}
        />
      ) : null}
    </>
  );
}

/** Money is not taken ahead of time. A minute covers a clock that is a little off. */
const schema = paymentCreateRequestSchema.refine(
  ({ received_at }) => Date.parse(received_at) <= Date.now() + 60_000,
  { path: ['received_at'] },
);

function PaymentForm({ balance }: { balance: GuardianBalance }) {
  const t = useTranslations();
  const locale = useLocale();
  const { is } = useViewer();
  const { guardian, open_invoices: open, credit_minor } = balance;
  const currency = balance.currency as Currency;
  const zero = Amount.zero(currency);
  const [opened] = useState(() => toLocalInput(new Date().toISOString(), DEFAULT_TIME_ZONE));
  const [typed, setTyped] = useState('');
  const [method, setMethod] = useState('CASH');
  /** What a person wrote beside each invoice. Null while the oldest are paid first. */
  const [own, setOwn] = useState<Readonly<Record<string, string>> | null>(null);
  const [preview, setPreview] = useState<Body | null>(null);
  /** The same payment sent again keeps its key, also after the preview was closed. */
  const keys = useRef(new Map<string, string>());

  const amount = amountIn(typed, currency);
  const balances = open.map(({ balance_minor }) => moneyOf(balance_minor, currency));
  const parts = own
    ? open.map(({ id }) => (own[id]?.trim() ? amountIn(own[id], currency) : zero))
    : settleInOrder(amount ?? zero, balances).parts;
  const tooMuch = parts.map((part, index) => part !== null && part.compare(balances[index]!) > 0);
  const used = Amount.sum(
    parts.map((part) => part ?? zero),
    currency,
  );
  const left = (amount ?? zero).minus(used);
  const problem =
    amount === null
      ? null
      : parts.includes(null)
        ? 'splitUnread'
        : tooMuch.includes(true)
          ? 'splitTooMuch'
          : left.isNegative
            ? 'splitOver'
            : used.isZero
              ? 'splitEmpty'
              : null;

  const allocations = open.flatMap(({ id }, index) => {
    const part = parts[index];
    return part && !part.isZero ? [{ invoice_id: id, amount_minor: part.minor }] : [];
  });
  const form = useForm<Body, Body>({
    schema,
    shape: (values) => ({
      ...values,
      guardian_id: guardian.id,
      currency,
      received_at: fromLocalInput(String(values.received_at ?? ''), DEFAULT_TIME_ZONE),
      // The invoices as they are on the screen, so that the payment does what was read.
      ...(allocations.length > 0 && allocations.length <= MAX_ALLOCATIONS ? { allocations } : {}),
    }),
    send: async (body) => body,
    onDone: (body) => {
      if (!problem && body) setPreview(body);
    },
  });
  const keyOf = (body: Body): string => {
    const content = JSON.stringify(body);
    const key = keys.current.get(content) ?? crypto.randomUUID();
    keys.current.set(content, key);
    return key;
  };
  return (
    <form {...form.handlers} noValidate className="flex flex-col gap-6">
      <Failure error={form.failure} />
      <div className="grid gap-4 sm:grid-cols-2">
        <AmountInput
          currency={currency}
          label={t('billing.amount')}
          name="/amount_minor"
          requiredText={t('common.required')}
          value={typed}
          onChange={({ target }) => setTyped(target.value)}
          error={form.messageFor('/amount_minor')}
        />
        {is('ACCOUNTANT') ? (
          <Select
            label={t('billing.method')}
            name="/method"
            value={method}
            onChange={({ target }) => setMethod(target.value)}
          >
            <MethodOptions />
          </Select>
        ) : (
          <div>
            <p className="text-body-sm font-medium">{t('billing.method')}</p>
            <input type="hidden" name="/method" value="CASH" />
            <p className="mt-2">{t('billing.cashOnly')}</p>
          </div>
        )}
        <Input
          type="datetime-local"
          label={t('billing.receivedOn')}
          name="/received_at"
          requiredText={t('common.required')}
          defaultValue={opened}
          error={form.messageFor('/received_at')}
        />
        {method === 'CASH' ? null : (
          <Input
            label={t('billing.reference')}
            helper={t('billing.referenceHelp')}
            name="/reference"
            dir="auto"
            maxLength={100}
            error={form.messageFor('/reference')}
          />
        )}
      </div>
      <fieldset className="flex min-w-0 flex-col gap-3 rounded-lg border border-default bg-surface p-4">
        <legend className="px-1 font-semibold">{t('billing.split')}</legend>
        <p className="text-body-sm text-secondary">
          {t(own ? 'billing.splitOwn' : 'billing.splitAuto')}
        </p>
        <ul className="divide-y divide-default">
          {open.map(({ id, number, child, cycle, due_date, status, balance_minor }, index) => (
            <li key={id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <span className="flex min-w-0 flex-col items-start gap-1">
                <span className="font-medium">
                  <bdi>{number}</bdi> · <bdi>{child.name[locale]}</bdi>
                </span>
                <span className="text-body-sm text-secondary">
                  {formatMonth(cycle, locale)} ·{' '}
                  {t('billing.dueOn', { day: formatDay(due_date, locale) })}
                </span>
                <span className="flex flex-wrap items-center gap-2 text-body-sm">
                  <InvoiceBadge status={status} />
                  <span>
                    {t('billing.balance')}:{' '}
                    <Money value={{ amount_minor: balance_minor, currency }} />
                  </span>
                </span>
              </span>
              {own ? (
                <AmountInput
                  currency={currency}
                  className="w-full sm:w-auto"
                  label={t('billing.paysOf', { number })}
                  value={own[id] ?? ''}
                  onChange={({ target }) => setOwn({ ...own, [id]: target.value })}
                  error={
                    parts[index] === null
                      ? t('fields.invalid.amount')
                      : tooMuch[index]
                        ? t('billing.moreThanOpen')
                        : undefined
                  }
                />
              ) : (
                <span className="text-end">
                  <span className="block text-body-sm text-secondary">{t('billing.pays')}</span>
                  <Money value={parts[index]!.toJSON()} />
                </span>
              )}
            </li>
          ))}
        </ul>
        <Button
          variant="ghost"
          className="self-start"
          onClick={() =>
            setOwn(
              own
                ? null
                : Object.fromEntries(
                    open.map(({ id }, index) => [
                      id,
                      parts[index]?.isPositive ? amountText(parts[index].minor, currency) : '',
                    ]),
                  ),
            )
          }
        >
          {t(own ? 'billing.splitReset' : 'billing.splitEdit')}
        </Button>
        {problem ? (
          <p role="alert" className="font-medium text-danger-600">
            {t(`billing.${problem}`)}
          </p>
        ) : null}
      </fieldset>
      {!problem && left.isPositive ? (
        <CreditExplainer left={left} name={guardian.name} had={credit_minor > 0} />
      ) : null}
      <Button type="submit" className="min-h-touch-lg self-start">
        {t('billing.toPreview')}
      </Button>
      {preview ? (
        <Preview
          body={preview}
          balance={balance}
          left={left}
          idempotencyKey={keyOf(preview)}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </form>
  );
}

/** More than what is owed is not an error. It is said before anything is recorded (BR-09). */
function CreditExplainer({ left, name, had }: { left: Amount; name: string; had?: boolean }) {
  const t = useTranslations('billing');
  return (
    <div role="status" className="rounded-lg border border-primary-600 bg-primary-100 p-4">
      <p className="font-semibold">
        {t.rich('creditTitle', { amount: () => <Money value={left.toJSON()} /> })}
      </p>
      <p className="mt-1">{t(had ? 'creditAdds' : 'creditExplained', { name })}</p>
    </div>
  );
}

/** The receipt as it will be. Confirming records it for good. */
function Preview({
  body,
  balance,
  left,
  idempotencyKey,
  onClose,
}: {
  body: Body;
  balance: GuardianBalance;
  left: Amount;
  idempotencyKey: string;
  onClose: () => void;
}) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const api = useApi();
  const router = useRouter();
  const { surface } = useViewer();
  const refresh = useRefreshBilling();
  const refusal = useRefusal();
  const { amount_minor, currency, method, received_at, reference } = body;
  const record = useMutation({
    mutationFn: () => api.request('post', '/payments', { body, idempotencyKey }),
    onSuccess: ({ data }: { data: Payment }) => {
      toast.success(t('recorded', { number: data.number }));
      router.push(recordHref(surface, 'payments', data.id));
      void refresh();
    },
  });
  const paid = new Map(body.allocations?.map((row) => [row.invoice_id, row.amount_minor]));
  return (
    <Sheet title={t('previewTitle')} onClose={onClose} guarded={false}>
      <div className="flex flex-col gap-6">
        <Money className="text-h1" value={{ amount_minor, currency }} />
        <Facts
          rows={[
            [t('payer'), <bdi key="p">{balance.guardian.name}</bdi>],
            [t('receivedOn'), formatDateTime(received_at, locale)],
            [t('method'), <MethodName key="m" method={method} />],
            ...(reference ? ([[t('reference'), <bdi key="r">{reference}</bdi>]] as const) : []),
          ]}
        />
        <Allocations
          currency={currency}
          credit={left.minor}
          rows={balance.open_invoices.flatMap(({ id, number, child, cycle }) => {
            const part = paid.get(id);
            return part
              ? [
                  {
                    id,
                    number: <bdi>{number}</bdi>,
                    child: child.name[locale],
                    cycle,
                    amount_minor: part,
                  },
                ]
              : [];
          })}
        />
        {left.isPositive ? <CreditExplainer left={left} name={balance.guardian.name} /> : null}
        <p className="text-secondary">{t('forGood')}</p>
        <Failure error={record.error} message={refusal(record.error)} />
        <div className="flex flex-wrap gap-3">
          <Button
            className="min-h-touch-lg"
            loading={record.isPending || record.isSuccess}
            onClick={() => record.mutate()}
          >
            {t('confirmPayment')}
          </Button>
          <Button variant="secondary" className="min-h-touch-lg" onClick={onClose}>
            {t('backToForm')}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
