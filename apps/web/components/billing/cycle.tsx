'use client';

import {
  invoiceGenerateRequestSchema,
  type RequestBodyOf,
  type ResponseBodyOf,
  type components,
} from '@kf/contracts';
import { formatDay, formatMonth, formatNumber } from '@kf/i18n';
import { Money as Amount, type Currency } from '@kf/shared';
import { Badge, Button, Input, cn, toast } from '@kf/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { ApiErrorCard } from '@/components/api-error-card';
import { today } from '@/components/children/data';
import { Facts, Loaded } from '@/components/children/section';
import { DataTable } from '@/components/data-table';
import { Failure } from '@/components/forms/parts';
import { Money } from '@/components/money';
import { Confirm } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { recordHref } from '@/lib/surfaces';
import { AssignPlan } from './assignments';
import {
  CURRENCY,
  MAX_ISSUE_BATCH,
  isFull,
  isReason,
  moneyOf,
  useAddressFilters,
  useBillingKey,
  useRefreshBilling,
  type InvoiceSummary,
} from './data';
import { BranchFilter, InvoiceBadge, InvoiceFlags, Panel } from './parts';

type Cycle = components['schemas']['InvoiceCycle'];
type Run = components['schemas']['InvoiceRun'];
type Result = ResponseBodyOf<'/invoices/issue-batch', 'post'>['data'][number];

const POLL_MS = 1_000;
const isActive = (run: Run | null): run is Run =>
  run?.status === 'QUEUED' || run?.status === 'RUNNING';

/**
 * A month of invoices from start to end (Design §07): what a run would make, the
 * run, the drafts with what stands out, and issuing them.
 */
export function CycleRun() {
  const t = useTranslations();
  const api = useApi();
  const key = useBillingKey();
  const { values, change } = useAddressFilters(['cycle', 'branch']);
  const month = invoiceGenerateRequestSchema.shape.cycle_month.safeParse(values.cycle);
  const cycle = month.success ? month.data : today().slice(0, 7);
  const { branch } = values;
  const query = useQuery({
    queryKey: key('cycle', { cycle, branch }),
    queryFn: ({ signal }) =>
      api.request('get', '/invoice-cycles/{cycle}', {
        params: { cycle },
        query: { 'filter[branch_id]': branch || null },
        signal,
      }),
    select: ({ data }) => data,
  });
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-h1 font-semibold">{t('sections.cycle')}</h1>
        <p className="mt-1 text-secondary">{t('billing.cycleIntro')}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Input
          type="month"
          label={t('billing.cycle')}
          value={cycle}
          onChange={({ target }) => change({ cycle: target.value })}
        />
        <BranchFilter value={branch} onChange={(next) => change({ branch: next })} />
      </div>
      <Loaded query={query}>{(data) => <Stage key={`${cycle}/${branch}`} cycle={data} />}</Loaded>
    </div>
  );
}

function Stage({ cycle }: { cycle: Cycle }) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const { latest_run: run, period, drafts, issued } = cycle;
  const count = (value: number) => formatNumber(value, locale);
  const [results, setResults] = useState<readonly Failed[]>([]);
  return (
    <>
      <Panel title={formatMonth(cycle.cycle, locale)}>
        <Facts
          rows={[
            [
              t('period'),
              t('fromTo', {
                from: formatDay(period.from, locale),
                to: formatDay(period.to, locale),
              }),
            ],
            [t('childrenInCare'), count(cycle.children)],
            [t('toCreate'), count(cycle.to_create)],
            [t('draftsNow'), <CountAndTotal key="d" count={count(drafts.count)} total={drafts} />],
            [t('issuedNow'), <CountAndTotal key="i" count={count(issued.count)} total={issued} />],
          ]}
        />
        {isActive(run) ? <Progress run={run} /> : <Start cycle={cycle} />}
      </Panel>
      {cycle.missing_assignment.length > 0 ? <Missing cycle={cycle} /> : null}
      {results.length > 0 ? <NotIssued failed={results} /> : null}
      {drafts.count > 0 && !isActive(run) ? <Review cycle={cycle} onResults={setResults} /> : null}
      {drafts.count === 0 && issued.count > 0 && cycle.to_create === 0 && !isActive(run) ? (
        <p role="status" className="flex items-center gap-2 text-h3 font-semibold">
          <CircleCheck aria-hidden className="size-6 text-success-600" />
          {t('allIssued')}
        </p>
      ) : null}
    </>
  );
}

const CountAndTotal = ({ count, total }: { count: string; total: Cycle['drafts'] }) => (
  <span className="flex flex-wrap gap-x-3">
    <span>{count}</span>
    {total.count > 0 ? (
      <Money value={{ amount_minor: total.total_minor, currency: total.currency }} />
    ) : null}
  </span>
);

/** The preview's one button, and what the last run did. */
function Start({ cycle }: { cycle: Cycle }) {
  const t = useTranslations('billing');
  const api = useApi();
  const refresh = useRefreshBilling();
  const { latest_run: last, to_create, drafts } = cycle;
  // Pressed again after a lost answer, it is the same run.
  const key = useRef<Record<string, string>>({});
  const start = useMutation({
    mutationFn: (refresh_drafts: boolean) => {
      const body: RequestBodyOf<'/invoices/generate-cycle', 'post'> = {
        cycle_month: cycle.cycle,
        ...(cycle.branch_id ? { branch_id: cycle.branch_id } : {}),
        refresh_drafts,
      };
      const idempotencyKey = (key.current[String(refresh_drafts)] ??= crypto.randomUUID());
      return api.request('post', '/invoices/generate-cycle', {
        body,
        idempotencyKey,
      });
    },
    onSuccess: () => {
      key.current = {};
      return refresh();
    },
  });
  return (
    <>
      {last ? <LastRun run={last} /> : null}
      <Failure error={start.error} />
      <div className="flex flex-wrap gap-3">
        {to_create > 0 ? (
          <Button loading={start.isPending && !start.variables} onClick={() => start.mutate(false)}>
            {t('makeDrafts', { count: to_create })}
          </Button>
        ) : null}
        {drafts.count > 0 ? (
          <Button
            variant="secondary"
            loading={start.isPending && start.variables}
            onClick={() => start.mutate(true)}
          >
            {t('recalculate')}
          </Button>
        ) : null}
      </div>
      {drafts.count > 0 ? (
        <p className="text-body-sm text-secondary">{t('recalculateHelp')}</p>
      ) : null}
      {to_create === 0 && drafts.count === 0 && cycle.issued.count === 0 ? (
        <p className="text-secondary">{t('nothingToCreate')}</p>
      ) : null}
    </>
  );
}

function LastRun({ run }: { run: Run }) {
  const t = useTranslations('billing');
  const problem = run.status === 'FAILED' || run.failed > 0;
  return (
    <p
      role="status"
      className={cn('rounded-md p-3', problem ? 'bg-danger-100 font-medium' : 'bg-success-100')}
    >
      {run.status === 'FAILED'
        ? t('runFailed')
        : [
            t('runDone', { created: run.created, kept: run.kept }),
            ...(run.refreshed > 0 ? [t('runRefreshed', { count: run.refreshed })] : []),
            ...(run.failed > 0 ? [t('runMissed', { count: run.failed })] : []),
          ].join(' ')}
    </p>
  );
}

/** Design §16: a run says how far it is. */
function Progress({ run }: { run: Run }) {
  const t = useTranslations('billing');
  const api = useApi();
  const key = useBillingKey();
  const refresh = useRefreshBilling();
  const { data, error, refetch } = useQuery({
    queryKey: key('run', { id: run.id }),
    queryFn: ({ signal }) =>
      api.request('get', '/invoice-runs/{id}', { params: { id: run.id }, signal }),
    refetchInterval: ({ state }) => (state.data && !isActive(state.data.data) ? false : POLL_MS),
  });
  const { done, total } = data?.data ?? run;
  const finished = data !== undefined && !isActive(data.data);
  useEffect(() => {
    if (finished) void refresh();
    // `refresh` is new on every render; the run ends once.
  }, [finished]);
  return (
    <div className="flex flex-col gap-2">
      <p id="run-progress" role="status" className="font-medium">
        {total === 0 ? t('runQueued') : t('runProgress', { done, total })}
      </p>
      <div
        role="progressbar"
        aria-labelledby="run-progress"
        aria-valuemin={0}
        aria-valuemax={total || 1}
        aria-valuenow={done}
        className="h-2 overflow-hidden rounded-full bg-neutral-100"
      >
        <div
          className="h-full rounded-full bg-primary-600"
          style={{ inlineSize: total === 0 ? '0%' : `${(done / total) * 100}%` }}
        />
      </div>
      <p className="text-body-sm text-secondary">{t('runLeave')}</p>
      {error ? <ApiErrorCard error={error} onRetry={() => void refetch()} /> : null}
    </div>
  );
}

/** Children who would get no invoice. They are named, never skipped in silence (BILL-006). */
function Missing({ cycle }: { cycle: Cycle }) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const [child, setChild] = useState<{ id: string; name: string } | null>(null);
  return (
    <section
      aria-labelledby="missing-plan"
      className="flex flex-col gap-3 rounded-lg border border-warning-600 bg-warning-100 p-4"
    >
      <h2 id="missing-plan" className="flex items-center gap-2 text-h3 font-semibold">
        <TriangleAlert aria-hidden className="size-5 text-warning-600" />
        {t('missingPlan', { count: cycle.missing_assignment.length })}
      </h2>
      <p>{t('missingPlanHelp')}</p>
      <ul className="flex flex-col divide-y divide-default rounded-md bg-surface px-3">
        {cycle.missing_assignment.map(({ id, name }) => (
          <li key={id} className="flex flex-wrap items-center justify-between gap-3 py-2">
            <bdi>{name[locale]}</bdi>
            <Button
              variant="ghost"
              aria-label={`${t('assign')}: ${name[locale]}`}
              onClick={() => setChild({ id, name: name[locale] })}
            >
              {t('assign')}
            </Button>
          </li>
        ))}
      </ul>
      {child ? (
        <AssignPlan
          childId={child.id}
          name={child.name}
          from={cycle.period.from}
          onClose={() => setChild(null)}
        />
      ) : null}
    </section>
  );
}

/** Drafts that somebody has to tick by hand, because the amount looks wrong. */
const needsLook = ({ flags }: InvoiceSummary) =>
  flags.includes('unusual_amount') || flags.includes('zero_total');
const versionKey = ({ id, version }: InvoiceSummary) => `${id}/${version}`;

interface Failed {
  readonly invoice: InvoiceSummary;
  readonly code: string | null;
}

/**
 * Every draft of the cycle, the ones that stand out first. Issuing sends the
 * versions that are on the screen, so a draft that changed meanwhile is refused.
 */
function Review({
  cycle,
  onResults,
}: {
  cycle: Cycle;
  onResults: (failed: readonly Failed[]) => void;
}) {
  const t = useTranslations('billing');
  const api = useApi();
  const key = useBillingKey();
  const drafts = useQuery({
    queryKey: key('drafts', { cycle: cycle.cycle, branch: cycle.branch_id }),
    queryFn: async ({ signal }) => {
      const rows: InvoiceSummary[] = [];
      let cursor: string | null = null;
      do {
        const page: ResponseBodyOf<'/invoices', 'get'> = await api.request('get', '/invoices', {
          signal,
          query: {
            limit: 100,
            cursor,
            'filter[status]': 'DRAFT',
            'filter[cycle]': cycle.cycle,
            'filter[branch_id]': cycle.branch_id,
          },
        });
        rows.push(...page.data.filter(isFull));
        cursor = page.meta.next_cursor;
      } while (cursor);
      return rows;
    },
  });
  return (
    <section aria-labelledby="review">
      <h2 id="review" className="text-h2 font-semibold">
        {t('review')}
      </h2>
      <p className="mt-1 mb-4 max-w-form text-secondary">{t('reviewIntro')}</p>
      <Loaded query={drafts}>{(rows) => <Drafts rows={rows} onResults={onResults} />}</Loaded>
    </section>
  );
}

const rank = (invoice: InvoiceSummary) =>
  invoice.needs_discount_approval ? 0 : needsLook(invoice) ? 1 : invoice.flags.length > 0 ? 2 : 3;

function Drafts({
  rows,
  onResults,
}: {
  rows: readonly InvoiceSummary[];
  onResults: (failed: readonly Failed[]) => void;
}) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const [chosen, setChosen] = useState<Readonly<Record<string, boolean>>>({});
  // What was chosen when the dialog opened: a refresh behind it changes nothing there.
  const [asking, setAsking] = useState<{
    invoices: readonly InvoiceSummary[];
    total: Amount;
  } | null>(null);
  const sorted = [...rows].sort(
    (a, b) => rank(a) - rank(b) || a.child.name[locale].localeCompare(b.child.name[locale], locale),
  );
  const isChosen = (invoice: InvoiceSummary) =>
    !invoice.needs_discount_approval && (chosen[versionKey(invoice)] ?? !needsLook(invoice));
  const issuable = sorted.filter((invoice) => !invoice.needs_discount_approval);
  const picked = sorted.filter(isChosen);
  const currency = (rows[0]?.currency ?? CURRENCY) as Currency;
  const total = Amount.sum(
    picked.map((invoice) => moneyOf(invoice.total_minor, invoice.currency)),
    currency,
  );
  const all = picked.length === issuable.length;
  return (
    <>
      <label className="flex min-h-touch items-center gap-3 font-medium">
        <input
          type="checkbox"
          checked={all && issuable.length > 0}
          disabled={issuable.length === 0}
          onChange={() =>
            setChosen(Object.fromEntries(issuable.map((row) => [versionKey(row), !all])))
          }
          className="focus-ring size-5 shrink-0 accent-primary-600"
        />
        {t('chooseAll')}
      </label>
      <DataTable
        caption={t('review')}
        rows={sorted}
        rowKey={({ id }) => id}
        rowClassName={(row) => rank(row) < 2 && 'bg-warning-100/40'}
        columns={[
          {
            id: 'child',
            label: t('child'),
            cell: (invoice) => (
              <label className="flex min-h-touch flex-1 items-center gap-3">
                <input
                  type="checkbox"
                  checked={isChosen(invoice)}
                  disabled={invoice.needs_discount_approval}
                  onChange={({ target }) =>
                    setChosen({ ...chosen, [versionKey(invoice)]: target.checked })
                  }
                  className="focus-ring size-5 shrink-0 accent-primary-600"
                />
                <bdi>{invoice.child.name[locale]}</bdi>
              </label>
            ),
          },
          {
            id: 'flags',
            label: t('check'),
            cell: (invoice) => (
              <span className="flex flex-wrap items-center gap-2">
                {invoice.kind === 'PENALTY' ? (
                  <Badge icon={TriangleAlert}>{t('lateFee')}</Badge>
                ) : null}
                <InvoiceFlags invoice={invoice} />
              </span>
            ),
          },
          {
            id: 'total',
            label: t('total'),
            numeric: true,
            cell: ({ total_minor: amount_minor, currency: unit }) => (
              <Money value={{ amount_minor, currency: unit }} />
            ),
          },
          {
            id: 'open',
            label: t('details'),
            plain: true,
            cell: ({ id, child }) => (
              <Link
                href={recordHref('console', 'invoices', id)}
                aria-label={`${t('openDraft')}: ${child.name[locale]}`}
                className="focus-ring inline-flex min-h-touch items-center rounded-md font-medium text-primary-600 underline underline-offset-4"
              >
                {t('openDraft')}
              </Link>
            ),
          },
        ]}
      />
      <div className="sticky bottom-[calc(4.0625rem+env(safe-area-inset-bottom))] z-base mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-default bg-surface p-4 shadow-2 md:bottom-0">
        <p role="status" className="font-medium">
          {t.rich('chosen', {
            count: picked.length,
            of: rows.length,
            amount: () => <Money value={total.toJSON()} />,
          })}
        </p>
        <Button
          disabled={picked.length === 0}
          onClick={() => setAsking({ invoices: picked, total })}
        >
          {t('issueMany', { count: picked.length })}
        </Button>
      </div>
      {asking ? (
        <IssueBatch {...asking} onResults={onResults} onClose={() => setAsking(null)} />
      ) : null}
    </>
  );
}

function IssueBatch({
  invoices,
  total,
  onResults,
  onClose,
}: {
  invoices: readonly InvoiceSummary[];
  total: Amount;
  onResults: (failed: readonly Failed[]) => void;
  onClose: () => void;
}) {
  const t = useTranslations('billing');
  const api = useApi();
  const refresh = useRefreshBilling();
  const [batches] = useState(() =>
    Array.from({ length: Math.ceil(invoices.length / MAX_ISSUE_BATCH) }, (_, index) => ({
      key: crypto.randomUUID(),
      rows: invoices.slice(index * MAX_ISSUE_BATCH, (index + 1) * MAX_ISSUE_BATCH),
    })),
  );
  const issue = useMutation({
    mutationFn: async () => {
      const results: Result[] = [];
      // One after the other, so that the numbers follow the order on the screen. A
      // second try repeats the keys, and what was issued before answers the same.
      for (const { key, rows } of batches) {
        const { data } = await api.request('post', '/invoices/issue-batch', {
          idempotencyKey: key,
          body: { invoices: rows.map(({ id, version }) => ({ id, version })) },
        });
        results.push(...data);
      }
      return results;
    },
    onSuccess: (results) => {
      const failed = results.flatMap(({ id, result, code }) => {
        const invoice = invoices.find((row) => row.id === id);
        return result === 'FAILED' && invoice ? [{ invoice, code }] : [];
      });
      const issued = results.length - failed.length;
      if (issued > 0) toast.success(t('issuedToast', { count: issued }));
      onResults(failed);
      onClose();
      void refresh();
    },
    // Some batches may have gone through before the one that failed.
    onError: () => void refresh(),
  });
  return (
    <Confirm
      destructive={false}
      title={t('issueManyTitle', { count: invoices.length })}
      body={t.rich('issueManyBody', { amount: () => <Money value={total.toJSON()} /> })}
      action={t('issueMany', { count: invoices.length })}
      pending={issue.isPending}
      failure={<Failure error={issue.error} />}
      onConfirm={() => issue.mutate()}
      onClose={onClose}
    />
  );
}

function NotIssued({ failed }: { failed: readonly Failed[] }) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const why = (code: string | null) =>
    isReason(code)
      ? t(`refused.${code}`)
      : t(code === 'VERSION_CONFLICT' ? 'refused.changed' : 'refused.gone');
  return (
    <section role="alert" className="rounded-lg border border-danger-600 bg-danger-100 p-4">
      <h2 className="text-h3 font-semibold">{t('notIssued', { count: failed.length })}</h2>
      <ul className="mt-2 flex flex-col gap-2">
        {failed.map(({ invoice, code }) => (
          <li key={invoice.id}>
            <bdi className="font-medium">{invoice.child.name[locale]}</bdi>: {why(code)}{' '}
            <InvoiceBadge status={invoice.status} />
          </li>
        ))}
      </ul>
    </section>
  );
}
