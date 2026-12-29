'use client';

import {
  creditNoteCreateRequestSchema,
  invoiceUpdateRequestSchema,
  type RequestBodyOf,
} from '@kf/contracts';
import { amountText, formatDate, formatDay, formatMonth } from '@kf/i18n';
import { Badge, Button, Input, Select, Textarea, toast } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { ChevronLeft, CircleCheck, CircleX, Clock, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState, type ReactNode } from 'react';
import { AmountInput } from '@/components/amount-input';
import { versionTag } from '@/components/children/data';
import { Facts, Loaded } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { Money } from '@/components/money';
import { useViewer } from '@/components/roles';
import { Confirm, Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { recordHref } from '@/lib/surfaces';
import { useForm } from '@/lib/use-form';
import { useRequestKey } from '@/lib/use-request-key';
import {
  isFull,
  moneyOf,
  useInvoice,
  usePercent,
  useRefreshBilling,
  useRefusal,
  type CreditNote,
  type InvoiceDetail,
  type InvoiceLine,
} from './data';
import { InvoiceBadge, InvoiceFlags, Panel } from './parts';

export function InvoiceRecord({ id }: { id: string }) {
  const t = useTranslations('billing');
  const { surface } = useViewer();
  const query = useInvoice(id);
  return (
    <div className="flex max-w-form flex-col gap-6">
      <Link
        href={surface === 'parent' ? '/parent/payments' : `/${surface}/invoices`}
        className="focus-ring inline-flex min-h-touch items-center gap-1 self-start rounded-md font-medium text-primary-600"
      >
        <ChevronLeft aria-hidden className="size-5 rtl:rotate-180" />
        {t(surface === 'parent' ? 'backToPayments' : 'allInvoices')}
      </Link>
      <Loaded query={query}>
        {(invoice) =>
          isFull(invoice) ? (
            <Record invoice={invoice} reload={() => void query.refetch()} />
          ) : (
            <p>
              <bdi>{invoice.number}</bdi> <InvoiceBadge status={invoice.status} />
            </p>
          )
        }
      </Loaded>
    </div>
  );
}

type Open = 'adjust' | 'issue' | 'discard' | 'approve' | 'credit' | null;

function Record({ invoice, reload }: { invoice: InvoiceDetail; reload: () => void }) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const { surface, can } = useViewer();
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const { status, number, child, cycle, period, kind, due_date, issued_at, overdue_days } = invoice;
  const draft = status === 'DRAFT';
  const waits = invoice.needs_discount_approval;
  return (
    <>
      <header className="flex flex-col items-start gap-2">
        <h1 className="text-h1 font-semibold">
          <bdi>{number ?? t('draftOf', { month: formatMonth(cycle, locale) })}</bdi>
        </h1>
        <p className="text-h3">
          <bdi>{child.name[locale]}</bdi>
        </p>
        <span className="flex flex-wrap gap-2">
          <InvoiceBadge status={status} />
          <InvoiceFlags invoice={invoice} />
        </span>
      </header>
      <Facts
        rows={[
          [
            t('period'),
            t('fromTo', { from: formatDay(period.from, locale), to: formatDay(period.to, locale) }),
          ],
          ...(issued_at ? ([[t('issuedOn'), formatDate(issued_at, locale)]] as const) : []),
          ...(due_date ? ([[t('due'), formatDay(due_date, locale)]] as const) : []),
          ...(overdue_days ? ([[t('late'), t('lateDays', { days: overdue_days })]] as const) : []),
        ]}
      />
      {kind === 'PENALTY' && invoice.late_fee_for ? (
        <p>
          {t('lateFeeFor')}{' '}
          <Link
            href={recordHref(surface, 'invoices', invoice.late_fee_for.id)}
            className="focus-ring rounded-sm text-primary-600 underline underline-offset-4"
          >
            <bdi>{invoice.late_fee_for.number}</bdi>
          </Link>
        </p>
      ) : null}
      <Lines invoice={invoice} />
      {draft ? (
        <>
          {waits ? (
            <p className="rounded-md bg-warning-100 p-3 font-medium">
              {t(can('fee-plan:approve') ? 'approveHint' : 'waitsForOwner')}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            {waits && can('fee-plan:approve') ? (
              <Button onClick={() => setOpen('approve')}>{t('approveDiscount')}</Button>
            ) : null}
            {can('invoice:issue') ? (
              <Button disabled={waits} onClick={() => setOpen('issue')}>
                {t('issue')}
              </Button>
            ) : null}
            {can('invoice:update') ? (
              <>
                <Button variant="secondary" onClick={() => setOpen('adjust')}>
                  {t('adjust')}
                </Button>
                <Button variant="ghost" onClick={() => setOpen('discard')}>
                  {t('discard')}
                </Button>
              </>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <Paid invoice={invoice} />
          <CreditNotes notes={invoice.credit_notes} />
          {can('credit-note:create') ? (
            <div className="flex flex-col items-start gap-2">
              <p className="text-secondary">{t('final')}</p>
              <Button variant="secondary" onClick={() => setOpen('credit')}>
                {t('askCredit')}
              </Button>
            </div>
          ) : null}
        </>
      )}
      {open === 'adjust' ? <Adjust invoice={invoice} onClose={close} /> : null}
      {open === 'credit' ? <AskCredit invoice={invoice} onClose={close} /> : null}
      {open === 'issue' || open === 'discard' || open === 'approve' ? (
        <Step key={open} step={open} invoice={invoice} reload={reload} onClose={close} />
      ) : null}
    </>
  );
}

/** Every line, and how the amounts add up to the balance. */
function Lines({ invoice }: { invoice: InvoiceDetail }) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const { surface } = useViewer();
  const { currency, lines, status } = invoice;
  const row = 'flex items-baseline justify-between gap-4 py-3';
  const sum = (label: ReactNode, amount_minor: number, strong = false) => (
    <div className={`${row} ${strong ? 'text-h3 font-semibold' : ''}`}>
      <dt>{label}</dt>
      <dd>
        <Money value={{ amount_minor, currency }} />
      </dd>
    </div>
  );
  const off = (minor: number) => moneyOf(minor, currency).negated().minor;
  return (
    <Panel title={t('lines')}>
      {lines.length === 0 ? (
        <p className="text-secondary">{t('noLines')}</p>
      ) : (
        <ul className="divide-y divide-default">
          {lines.map((line) => (
            <li key={line.id} className={row}>
              <span className="min-w-0">
                <bdi className="font-medium">{line.description[locale]}</bdi>
                <LineNote line={line} currency={currency} />
                {line.reason && surface !== 'parent' ? (
                  <span className="block text-body-sm text-secondary">
                    {t('reasonIs', { reason: line.reason })}
                  </span>
                ) : null}
              </span>
              <Money value={{ amount_minor: line.amount_minor, currency }} />
            </li>
          ))}
        </ul>
      )}
      <dl className="border-t border-strong">
        {sum(t('total'), invoice.total_minor, true)}
        {invoice.paid_minor > 0 ? sum(t('paid'), off(invoice.paid_minor)) : null}
        {invoice.credited_minor > 0 ? sum(t('credited'), off(invoice.credited_minor)) : null}
        {status === 'DRAFT' ? null : sum(t('balance'), invoice.balance_minor, true)}
      </dl>
    </Panel>
  );
}

/** How an amount came about: "21 of 30 days, of 3,000", or "15% of 3,000". */
function LineNote({ line: { snapshot }, currency }: { line: InvoiceLine; currency: string }) {
  const t = useTranslations('billing');
  const percent = usePercent();
  if (!snapshot) return null;
  const { days, of_days, full_amount_minor, rate_bp, base_minor, sibling_rank } = snapshot;
  const amount = (amount_minor: number) => <Money value={{ amount_minor, currency }} />;
  const notes: ReactNode[] = [];
  if (days !== null && of_days !== null && full_amount_minor !== null) {
    notes.push(
      t.rich('proratedNote', { days, of: of_days, amount: () => amount(full_amount_minor) }),
    );
  }
  if (sibling_rank !== null) notes.push(t('siblingNote', { rank: sibling_rank }));
  if (rate_bp !== null && base_minor !== null) {
    notes.push(t.rich('rateNote', { rate: percent(rate_bp), amount: () => amount(base_minor) }));
  }
  return notes.map((note, index) => (
    <span key={index} className="block text-body-sm text-secondary">
      {note}
    </span>
  ));
}

function Paid({ invoice: { payments, currency } }: { invoice: InvoiceDetail }) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const { surface } = useViewer();
  if (payments.length === 0) return null;
  return (
    <Panel title={t('payments')}>
      <ul className="divide-y divide-default">
        {payments.map(({ payment_id, number, received_at, amount_minor }, index) => (
          <li
            key={payment_id ?? `other-${index}`}
            className="flex items-baseline justify-between gap-4 py-3"
          >
            {payment_id ? (
              <span>
                <Link
                  href={recordHref(surface, 'payments', payment_id)}
                  className="focus-ring rounded-sm font-medium text-primary-600 underline underline-offset-4"
                >
                  <bdi>{number}</bdi>
                </Link>
                {received_at ? (
                  <span className="block text-body-sm text-secondary">
                    {formatDate(received_at, locale)}
                  </span>
                ) : null}
              </span>
            ) : (
              <span>{t('otherGuardian')}</span>
            )}
            <Money value={{ amount_minor, currency }} />
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function CreditNotes({ notes }: { notes: readonly CreditNote[] }) {
  const t = useTranslations('billing');
  if (notes.length === 0) return null;
  return (
    <Panel title={t('creditNotes')}>
      <ul className="divide-y divide-default">
        {notes.map((note) => (
          <li key={note.id} className="flex items-start justify-between gap-4 py-3">
            <span className="flex flex-col items-start gap-1">
              {note.number ? <bdi className="font-medium">{note.number}</bdi> : null}
              <CreditNoteBadge status={note.status} />
              <span dir="auto">{note.reason}</span>
              {note.decision_note ? (
                <span className="text-body-sm text-secondary">
                  {t('rejectedBecause', { note: note.decision_note })}
                </span>
              ) : null}
            </span>
            <Money value={{ amount_minor: note.amount_minor, currency: note.currency }} />
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const CREDIT_STATUS = {
  PENDING: { tone: 'warning', icon: Clock },
  APPROVED: { tone: 'success', icon: CircleCheck },
  REJECTED: { tone: 'danger', icon: CircleX },
} as const;

export function CreditNoteBadge({ status }: { status: CreditNote['status'] }) {
  const t = useTranslations('billing.creditStatus');
  return <Badge {...CREDIT_STATUS[status]}>{t(status)}</Badge>;
}

/** Issue, discard, or the owner's yes to a manual discount: each asks first. */
function Step({
  step,
  invoice: { id, version, child },
  reload,
  onClose,
}: {
  step: 'issue' | 'discard' | 'approve';
  invoice: InvoiceDetail;
  reload: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const api = useApi();
  const router = useRouter();
  const { surface } = useViewer();
  const refresh = useRefreshBilling();
  const refusal = useRefusal();
  const run = useMutation({
    mutationFn: async () => {
      const init = { params: { id }, ifMatch: versionTag(version) };
      if (step === 'issue') await api.request('post', '/invoices/{id}/issue', init);
      else if (step === 'approve')
        await api.request('post', '/invoices/{id}/approve-discount', init);
      else await api.request('post', '/invoices/{id}/discard', init);
    },
    onSuccess: () => {
      toast.success(t(`steps.${step}.done`));
      onClose();
      if (step === 'discard') router.push(`/${surface}/invoices`);
      void refresh();
    },
    // Somebody may have changed the draft: it is read again before another try.
    onError: reload,
  });
  return (
    <Confirm
      destructive={step === 'discard'}
      title={t(`steps.${step}.title`)}
      body={t(`steps.${step}.body`, { name: child.name[locale] })}
      action={t(`steps.${step}.action`)}
      pending={run.isPending}
      failure={<Failure error={run.error} message={refusal(run.error)} />}
      onConfirm={() => run.mutate()}
      onClose={onClose}
    />
  );
}

interface AdjustmentValues {
  readonly direction?: string;
  readonly amount_minor?: unknown;
}

const MAX_ADJUSTMENTS = 20;

/** The whole list of a draft's adjustments (BR-06). What lowers the total waits for the owner. */
function Adjust({ invoice, onClose }: { invoice: InvoiceDetail; onClose: () => void }) {
  const t = useTranslations();
  const api = useApi();
  const refresh = useRefreshBilling();
  const { id, version, currency } = invoice;
  const next = useRef(0);
  const [rows, setRows] = useState<{ key: string; line: InvoiceLine | null }[]>(() => {
    const lines = invoice.lines.filter(({ type }) => type === 'ADJUSTMENT');
    return lines.length > 0
      ? lines.map((line) => ({ key: line.id, line }))
      : [{ key: 'new', line: null }];
  });
  const form = useForm({
    schema: invoiceUpdateRequestSchema,
    shape: ({ adjustments = [] }) => ({
      adjustments: (adjustments as AdjustmentValues[]).map(
        ({ direction, amount_minor, ...rest }) => ({
          ...rest,
          amount_minor:
            direction === 'discount' && typeof amount_minor === 'number'
              ? moneyOf(amount_minor, currency).negated().minor
              : amount_minor,
        }),
      ),
    }),
    send: (body: RequestBodyOf<'/invoices/{id}', 'patch'>) =>
      api.request('patch', '/invoices/{id}', {
        params: { id },
        ifMatch: versionTag(version),
        body,
      }),
    onDone: () => {
      void refresh();
      toast.success(t('common.saved'));
      onClose();
    },
  });
  return (
    <Sheet title={t('billing.adjust')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-6">
        <p className="text-secondary">{t('billing.adjustIntro')}</p>
        <Failure error={form.failure} />
        {rows.map(({ key, line }, index) => {
          const at = `/adjustments/${index}`;
          const lowers = (line?.amount_minor ?? 0) < 0;
          const size = line && moneyOf(line.amount_minor, currency);
          return (
            <fieldset
              key={key}
              className="flex min-w-0 flex-col gap-4 rounded-md border border-default p-4"
            >
              <legend className="px-1 font-semibold">
                {t('billing.adjustment', { number: index + 1 })}
              </legend>
              <Select
                label={t('billing.direction')}
                name={`${at}/direction`}
                defaultValue={lowers ? 'discount' : 'charge'}
              >
                <option value="charge">{t('billing.charge')}</option>
                <option value="discount">{t('billing.manualDiscount')}</option>
              </Select>
              <AmountInput
                currency={currency}
                label={t('billing.amount')}
                name={`${at}/amount_minor`}
                requiredText={t('common.required')}
                defaultValue={
                  size ? amountText((lowers ? size.negated() : size).minor, currency) : ''
                }
                error={form.messageFor(`${at}/amount_minor`)}
              />
              {(['ar', 'en'] as const).map((language) => (
                <Input
                  key={language}
                  label={t(`billing.familyReads.${language}`)}
                  name={`${at}/description/${language}`}
                  lang={language}
                  dir={language === 'ar' ? 'rtl' : 'ltr'}
                  maxLength={200}
                  requiredText={t('common.required')}
                  defaultValue={line?.description[language] ?? ''}
                  error={form.messageFor(`${at}/description/${language}`)}
                />
              ))}
              <Textarea
                label={t('billing.reason')}
                helper={t('billing.reasonHelp')}
                name={`${at}/reason`}
                dir="auto"
                rows={2}
                maxLength={500}
                requiredText={t('common.required')}
                defaultValue={line?.reason ?? ''}
                error={form.messageFor(`${at}/reason`)}
              />
              <Button
                variant="ghost"
                className="self-start"
                onClick={() => {
                  form.forget();
                  setRows(rows.filter((row) => row.key !== key));
                }}
              >
                {t('billing.removeAdjustment', { number: index + 1 })}
              </Button>
            </fieldset>
          );
        })}
        {rows.length < MAX_ADJUSTMENTS ? (
          <Button
            variant="secondary"
            icon={<Plus />}
            className="self-start"
            onClick={() => setRows([...rows, { key: `new-${(next.current += 1)}`, line: null }])}
          >
            {t('billing.addAdjustment')}
          </Button>
        ) : null}
        <Button type="submit" loading={form.pending} className="min-h-touch-lg">
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

/** An issued invoice never changes. A credit note takes something off it once an owner agrees. */
function AskCredit({ invoice, onClose }: { invoice: InvoiceDetail; onClose: () => void }) {
  const t = useTranslations();
  const api = useApi();
  const refresh = useRefreshBilling();
  const { id, currency, total_minor, credited_minor } = invoice;
  const { key, onInput } = useRequestKey();
  const most = moneyOf(total_minor, currency)
    .minus(moneyOf(credited_minor, currency))
    .atLeast(moneyOf(0, currency));
  const form = useForm({
    schema: creditNoteCreateRequestSchema,
    shape: (values) => ({ ...values, invoice_id: id }),
    send: (body: RequestBodyOf<'/credit-notes', 'post'>) =>
      api.request('post', '/credit-notes', { body, idempotencyKey: key.current }),
    onDone: () => {
      void refresh();
      toast.success(t('billing.creditAsked'));
      onClose();
    },
  });
  return (
    <Sheet title={t('billing.askCredit')} onClose={onClose}>
      <form {...form.handlers} onInput={onInput} noValidate className="flex flex-col gap-4">
        <p className="text-secondary">{t('billing.creditIntro')}</p>
        <Failure error={form.failure} />
        <AmountInput
          currency={currency}
          label={t('billing.amount')}
          name="/amount_minor"
          requiredText={t('common.required')}
          helper={t.rich('billing.atMost', { amount: () => <Money value={most.toJSON()} /> })}
          error={form.messageFor('/amount_minor')}
        />
        <Textarea
          label={t('billing.reason')}
          helper={t('billing.creditReasonHelp')}
          name="/reason"
          dir="auto"
          rows={3}
          maxLength={500}
          requiredText={t('common.required')}
          error={form.messageFor('/reason')}
        />
        <Button type="submit" loading={form.pending} className="mt-2 min-h-touch-lg">
          {t('billing.sendToOwner')}
        </Button>
      </form>
    </Sheet>
  );
}
